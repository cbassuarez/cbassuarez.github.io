package main

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gliderlabs/ssh"
)

type streetTTY struct {
	ssh.Session
	stderr bytes.Buffer
	status int
}

func (s *streetTTY) Pty() (ssh.Pty, <-chan ssh.Window, bool) { return ssh.Pty{}, nil, true }
func (s *streetTTY) Stderr() io.ReadWriter                   { return &s.stderr }
func (s *streetTTY) Exit(status int) error                   { s.status = status; return nil }

func TestStreetRefusesTerminal(t *testing.T) {
	s := &streetTTY{}
	serveStreet(s, nil)
	if s.status == 0 || !strings.Contains(s.stderr.String(), "ssh -T blog@ssh.cbassuarez.com walk | ffplay") {
		t.Fatal("expected piping instructions instead of binary data")
	}
}

func TestStreetStream(t *testing.T) {
	const mp3 = "ID3\x00\xff\n\r\n\x00"
	for _, tc := range []struct {
		name        string
		status      int
		media, body string
		length      int64
		want        string
		ok          bool
	}{
		{"MPEG", 200, "audio/mpeg", mp3, int64(len(mp3)), mp3, true},
		{"chunked", 200, "audio/mp3", mp3, -1, mp3, true},
		{"untagged", 200, "audio/mpeg", "\xff\xfb\x90\x64", -1, "\xff\xfb\x90\x64", true},
		{"unavailable", 404, "audio/mpeg", mp3, -1, "", false},
		{"redirect", 302, "audio/mpeg", mp3, -1, "", false},
		{"wrong type", 200, "text/html", mp3, -1, "", false},
		{"fallback", 200, "audio/mpeg", "<html>", -1, "", false},
		{"empty", 200, "audio/mpeg", "", 0, "", false},
		{"oversize", 200, "audio/mpeg", mp3, streetLimit + 1, "", false},
		{"truncated", 200, "audio/mpeg", mp3, 100, mp3, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := &http.Client{Timeout: time.Second, Transport: blogTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.String() != "https://cbassuarez.com/blog/continue/bowery.mp3" || r.Method != "GET" {
					t.Fatalf("unexpected fetch %v", r.URL)
				}
				header := http.Header{"Content-Type": {tc.media}, "Location": {"https://example.com/"}}
				return &http.Response{StatusCode: tc.status, ContentLength: tc.length, Header: header,
					Body: io.NopCloser(strings.NewReader(tc.body))}, nil
			})}
			var out bytes.Buffer
			err := streamStreet(t.Context(), client, &out)
			if (err == nil) != tc.ok || out.String() != tc.want {
				t.Fatalf("streamed %q, err %v", out.String(), err)
			}
			if client.Timeout != time.Second || client.CheckRedirect != nil {
				t.Fatal("shared article client changed")
			}
		})
	}
}

func TestStreetDisconnect(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	// Supply a prefix and hold EOF until cancellation. The player must receive
	// those first bytes before the rest of the recording has arrived.
	reader, writer := io.Pipe()
	defer writer.Close()
	client := &http.Client{Transport: blogTransport(func(r *http.Request) (*http.Response, error) {
		context.AfterFunc(r.Context(), func() { _ = writer.CloseWithError(context.Canceled) })
		return &http.Response{StatusCode: 200, ContentLength: -1, Body: reader,
			Header: http.Header{"Content-Type": {"audio/mpeg"}}}, nil
	})}
	player, dst := io.Pipe()
	defer player.Close()
	done := make(chan error, 1)
	go func() { done <- streamStreet(ctx, client, dst) }()
	go func() { _, _ = writer.Write([]byte("ID3")) }()
	timeout := time.AfterFunc(3*time.Second, func() { _ = player.Close() })
	defer timeout.Stop()
	var first [3]byte
	if _, err := io.ReadFull(player, first[:]); err != nil || string(first[:]) != "ID3" {
		t.Fatalf("no streaming prefix: %v", err)
	}
	cancel()
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("expected request cancellation")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("origin stream did not stop on disconnect")
	}
}
