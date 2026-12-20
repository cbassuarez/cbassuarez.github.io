package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/gliderlabs/ssh"
)

const (
	streetURL   = blogURL + "continue/bowery.mp3"
	streetLimit = 48 << 20
	streetPipe  = "ssh -T blog@ssh.cbassuarez.com walk | ffplay -nodisp -autoexit -loglevel error -"
)

// Only the Bowery recording travels over this channel. The two performances
// remain in the web edition's official video players.
func serveStreet(s ssh.Session, c *Content) {
	if _, _, pty := s.Pty(); pty {
		fmt.Fprint(s.Stderr(), "For the street recording, pipe the audio to a local player.\r\n"+streetPipe+"\r\n")
		_ = s.Exit(2)
		return
	}

	// A player reading at listening speed takes 16:32 and may pause. Expire
	// the channel, too, in case a stopped reader blocks an SSH write.
	ctx, cancel := context.WithTimeout(s.Context(), 30*time.Minute)
	defer cancel()
	stop := context.AfterFunc(ctx, func() { _ = s.Close() })
	defer stop()
	if err := streamStreet(ctx, c.client, s); err != nil && ctx.Err() == nil {
		fmt.Fprintln(s.Stderr(), "The street recording couldn’t be streamed. Try again or visit "+blogURL+"continue/")
		_ = s.Exit(1)
	}
}

func streamStreet(ctx context.Context, source *http.Client, dst io.Writer) error {
	client := *source
	client.Timeout = 0 // the stream has its own deadline, unlike short text requests
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, streetURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "audio/mpeg, audio/mp3")
	headers := time.AfterFunc(15*time.Second, cancel)
	resp, err := client.Do(req)
	headers.Stop()
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	media, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if resp.StatusCode != http.StatusOK || err != nil || (media != "audio/mpeg" && media != "audio/mp3") ||
		resp.ContentLength == 0 || resp.ContentLength > streetLimit {
		return errors.New("unexpected street recording response")
	}
	// Reject fallback HTML even if the origin assigns the requested MIME type.
	audio := bufio.NewReader(resp.Body)
	header, err := audio.Peek(3)
	if err != nil {
		return err
	}
	layerIII := header[0] == 0xff && header[1]&0xe6 == 0xe2
	if string(header) != "ID3" && !layerIII {
		return errors.New("missing MP3 header")
	}
	n, err := io.Copy(dst, io.LimitReader(audio, streetLimit))
	if err != nil {
		return err
	}
	if resp.ContentLength >= 0 && n != resp.ContentLength {
		return io.ErrUnexpectedEOF
	}
	if n == streetLimit && resp.ContentLength < 0 {
		if _, err := audio.Peek(1); err != io.EOF {
			return errors.New("street recording reached size limit")
		}
	}
	return nil
}
