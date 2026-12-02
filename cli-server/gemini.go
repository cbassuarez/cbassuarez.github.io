package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/url"
	"strings"
	"time"
)

// startGeminiServer implements the Gemini protocol on cfg.GeminiAddr. Routes
// mirror the SSH page names; the body is text/gemini with `=>` links.
func startGeminiServer(ctx context.Context, cfg Config, content *Content) error {
	if cfg.GeminiCert == "" || cfg.GeminiKey == "" {
		return errors.New("gemini: GEMINI_CERT_PATH and GEMINI_KEY_PATH must be set")
	}
	cert, err := tls.LoadX509KeyPair(cfg.GeminiCert, cfg.GeminiKey)
	if err != nil {
		return fmt.Errorf("gemini: load cert: %w", err)
	}
	tlsConfig := &tls.Config{
		Certificates: []tls.Certificate{cert},
		MinVersion:   tls.VersionTLS12,
		ClientAuth:   tls.RequestClientCert, // Gemini supports client certs but doesn't require them.
	}

	listener, err := tls.Listen("tcp", cfg.GeminiAddr, tlsConfig)
	if err != nil {
		return fmt.Errorf("gemini: listen: %w", err)
	}
	defer listener.Close()

	go func() {
		<-ctx.Done()
		_ = listener.Close()
	}()

	log.Printf("gemini: listening on %s (TLS) for host %s", cfg.GeminiAddr, cfg.GeminiHost)
	for {
		conn, err := listener.Accept()
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			var netErr net.Error
			if errors.As(err, &netErr) && netErr.Timeout() {
				continue
			}
			log.Printf("gemini: accept: %v", err)
			continue
		}
		go handleGeminiConn(conn, cfg, content)
	}
}

func handleGeminiConn(conn net.Conn, cfg Config, content *Content) {
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(15 * time.Second))

	reader := bufio.NewReader(io.LimitReader(conn, 1026)) // 1024 + CRLF
	rawLine, err := reader.ReadString('\n')
	if err != nil {
		return
	}
	requestLine := strings.TrimRight(rawLine, "\r\n")
	if len(requestLine) > 1024 {
		writeGeminiHeader(conn, 59, "request too long")
		return
	}
	u, err := url.Parse(requestLine)
	if err != nil || u.Scheme != "gemini" {
		writeGeminiHeader(conn, 59, "bad request")
		return
	}

	// A client certificate, if the visitor brought one, is their identity for
	// replies and the guestbook. Only its hash leaves this server.
	var cert []byte
	if tc, ok := conn.(*tls.Conn); ok {
		if peers := tc.ConnectionState().PeerCertificates; len(peers) > 0 {
			cert = peers[0].Raw
		}
	}
	visitor := NewVisitor("gemini", cert, conn.RemoteAddr(), content.RelaySecret)
	input, _ := url.QueryUnescape(u.RawQuery)

	if code, meta, body, handled := geminiMessageRoute(strings.TrimRight(u.Path, "/"), input, visitor, content); handled {
		writeGeminiHeader(conn, code, meta)
		if code == 20 {
			_, _ = io.WriteString(conn, body)
		}
		return
	}

	page := classifyGeminiPath(u.Path)
	body := renderGeminiPage(page, content)
	writeGeminiHeader(conn, 20, "text/gemini; charset=utf-8")
	_, _ = io.WriteString(conn, body)
}

const geminiMessagesFooter = "\n=> /board the board\n=> /board/post leave a line\n=> /dm write to seb\n=> /mail replies (needs a client certificate)\n=> / back to the letter\n"

// geminiMessageRoute handles the board, DMs, replies, the guestbook and the
// portfolio. Status 10 asks for input; 60 asks for a client certificate.
func geminiMessageRoute(path, input string, v Visitor, content *Content) (int, string, string, bool) {
	gemtext := "text/gemini; charset=utf-8"
	switch path {
	case "/board":
		return 20, gemtext, "# the board\n\n" + content.RenderBoard() + geminiMessagesFooter, true
	case "/board/post":
		if input == "" {
			return 10, "a line for the board (seb approves it first; then it fades over ten days)", "", true
		}
		return 20, gemtext, content.PostBoard(v, input) + geminiMessagesFooter, true
	case "/dm":
		if input == "" {
			prompt := "write to seb (only seb reads it)"
			if !v.CanReceiveReplies() {
				prompt += ". no client certificate, so a reply can't find you"
			}
			return 10, prompt, "", true
		}
		return 20, gemtext, content.SendDM(v, input) + geminiMessagesFooter, true
	case "/mail":
		if !v.CanReceiveReplies() {
			return 60, "a client certificate lets seb's replies find you", "", true
		}
		return 20, gemtext, "# replies\n\n" + content.RenderMail(v) + geminiMessagesFooter, true
	case "/sign":
		if !v.CanReceiveReplies() {
			return 60, "signing needs a client certificate, so each one signs once", "", true
		}
		if input == "" {
			return 10, "one line for the guestbook", "", true
		}
		return 20, gemtext, content.SignGuestbook(v, "gemini visitor", input) + geminiMessagesFooter, true
	case "/portfolio", "/portfolio.gmi":
		return 20, gemtext, content.Portfolio("portfolio"), true
	case "/portfolio/nus", "/portfolio/nus.gmi":
		return 20, gemtext, content.Portfolio("portfolio-nus"), true
	}
	return 0, "", "", false
}

func classifyGeminiPath(path string) string {
	trimmed := strings.TrimRight(path, "/")
	switch trimmed {
	case "", "/index.gmi", "/letter":
		return "letter"
	case "/feed", "/feed.gmi":
		return "feed"
	case "/status", "/status.gmi":
		return "status"
	case "/string", "/string.gmi":
		return "string"
	case "/room", "/room.gmi", "/anteroom":
		return "room"
	case "/works", "/works.gmi":
		return "works"
	case "/contact", "/contact.gmi":
		return "contact"
	case "/version", "/version.gmi":
		return "version"
	case "/humans", "/humans.txt":
		return "humans"
	case "/help":
		return "help"
	default:
		return "404"
	}
}

func renderGeminiPage(page string, content *Content) string {
	if page == "404" {
		return "# not found\n\nno page matches that path.\n\n=> / letter\n=> /feed feed\n=> /room /404 anteroom\n=> /works works\n=> /contact contact\n=> /version build\n"
	}
	body := content.RenderPage(page)
	footer := "\n=> / back to the letter\n=> /portfolio portfolio\n=> /board the board\n=> /dm write to seb\n=> /feed feed\n=> /string /labs/string\n=> /room /404 anteroom\n=> /works works\n=> /contact contact\n=> /version build\n=> /humans humans.txt\n"
	if !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	return body + footer
}

// writeGeminiHeader writes a Gemini status line: "<code> <meta>\r\n".
func writeGeminiHeader(w io.Writer, code int, meta string) {
	fmt.Fprintf(w, "%02d %s\r\n", code, meta)
}
