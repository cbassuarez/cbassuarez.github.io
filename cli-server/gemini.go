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
	if page == "404" {
		host := u.Host
		if host == "" {
			host = cfg.GeminiHost
		}
		home := &url.URL{Scheme: "gemini", Host: host, Path: "/"}
		writeGeminiHeader(conn, 51, "no page here. go back, or open "+home.String())
		return
	}
	body := renderGeminiPage(page, content)
	writeGeminiHeader(conn, 20, "text/gemini; charset=utf-8")
	_, _ = io.WriteString(conn, body)
}

const geminiMessagesFooter = "\n=> /board the board\n=> /board/post leave a line\n=> /dm write to seb\n=> /mail replies (needs a client certificate)\n=> / back to the letter\n"

// geminiMessageRoute handles the board, DMs, replies, the guestbook and the
// portfolio. Status 10 asks for input; 60 asks for a client certificate.
func geminiMessageRoute(path, input string, v Visitor, content *Content) (int, string, string, bool) {
	gemtext := "text/gemini; charset=utf-8"
	// Retraction uses the same certificate that wrote the message. An SSH
	// command cannot carry that identity, even when both reach the same worker.
	if strings.HasPrefix(path, "/delete/") {
		parts := strings.Split(strings.TrimPrefix(path, "/delete/"), "/")
		if len(parts) != 2 || (parts[0] != "board" && parts[0] != "dm") || parts[1] == "" {
			return 51, "no such message action. go back to the board or the letter", "", true
		}
		if !v.CanReceiveReplies() {
			return 60, "use the same client certificate you wrote with", "", true
		}
		if input == "" {
			return 10, "type delete to take back this message; anything else leaves it alone", "", true
		}
		if input != "delete" {
			return 20, gemtext, "nothing deleted.\n" + geminiMessagesFooter, true
		}
		return 20, gemtext, content.DeleteMessage(v, parts[0], parts[1]) + geminiMessagesFooter, true
	}
	switch path {
	case "/board":
		return 20, gemtext, "# the board\n\n" + content.renderBoard("") + geminiMessagesFooter, true
	case "/board/post":
		if input == "" {
			return 10, "a line for the board (seb approves it first; then it fades over ten days)", "", true
		}
		return 20, gemtext, content.PostBoard(v, input) + geminiMessagesFooter, true
	case "/dm":
		if input == "" {
			return 10, strings.ReplaceAll(dmPrompt(v), "\n", " "), "", true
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
		return 20, gemtext, geminiPortfolio(content.Portfolio("portfolio")), true
	case "/portfolio/nus", "/portfolio/nus.gmi":
		return 20, gemtext, geminiPortfolio(content.Portfolio("portfolio-nus")), true
	}
	return 0, "", "", false
}

// The shared portfolio uses virtual SSH paths as actions inside its TUI.
// They are not commands an external SSH URL handler can launch. Give Gemini
// readers the actual connection instructions; leave the TUI's source intact.
func geminiPortfolio(source string) string {
	lines := strings.Split(source, "\n")
	pre := false
	for i, line := range lines {
		if strings.HasPrefix(line, "```") {
			pre = !pre
			continue
		}
		if pre || !strings.HasPrefix(line, "=>") {
			continue
		}
		fields := strings.Fields(line[2:])
		if len(fields) == 0 {
			continue
		}
		u, err := url.Parse(fields[0])
		if err != nil || u.Scheme != "ssh" || u.Hostname() != "ssh.cbassuarez.com" || u.User == nil || u.User.Username() != "portfolio" || u.Path == "" || u.Path == "/" {
			continue
		}
		label := strings.Join(fields[1:], " ")
		if label == "" {
			label = strings.TrimPrefix(u.Path, "/")
		}
		lines[i] = "=> https://cbassuarez.com/access SSH instructions: " + label
	}
	return strings.Join(lines, "\n")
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
	case "/constructions", "/constructions.gmi":
		return "constructions"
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
	if page == "letter" {
		return geminiLetter(content.Letter())
	}
	if page == "help" {
		return "# from here\n\nread and write here. sound and the interactive project tools live in the SSH letter, portfolio or your browser.\n\n" + geminiHomeLinks + geminiMoreLinks + "\n=> / back to the letter\n"
	}
	if page == "constructions" {
		return constructionsGemtext + "\n=> / back to the letter\n"
	}
	if page == "contact" {
		return "# to reach me\n\nwrite here with a client certificate if you want a reply to find you here. return to /mail with the same certificate. without one, include an email address if you want an answer.\n\nmessages fade over ten days once read.\n\n=> /dm write to seb (private)\n=> /mail check for a reply\n=> mailto:contact@cbassuarez.com email me\n=> https://cbassuarez.com/contact contact on the website\n=> / back to the letter\n"
	}
	if page == "string" {
		return "# String\n\n" + content.renderString() + "\nthis Gemini page is an introduction. to play, open the browser instrument below or run this in your terminal:\n\n```\nssh -t ssh.cbassuarez.com string\n```\n\n=> https://cbassuarez.com/labs/string play String in your browser\n=> / back to the letter\n"
	}
	body := content.RenderPage(page)
	footer := "\n=> / back to the letter\n=> /help from here\n"
	switch page {
	case "feed":
		footer = "\n=> https://cbassuarez.com/labs/feed feed on the website\n" + footer
	case "room":
		footer = "\n=> https://cbassuarez.com/this-does-not-exist visit the anteroom on the website\n" + footer
	case "works":
		footer = "\n=> /portfolio read my portfolio\n=> https://cbassuarez.com/works works on the website\n" + footer
	}
	if !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	return body + footer
}

// The letter is shared prose followed by a protocol-specific menu. Keep the
// explicit boundary in the canonical file so an edit to its voice is reflected
// here without trying to interpret or reflow shell commands as Gemtext.
func geminiLetter(letter string) string {
	intro := letterOpening(letter)
	intro = strings.Replace(intro, "from the command line", "over Gemini", 1)
	return intro + "\n\n" + geminiHomeLinks + "\n— seb\n"
}

const geminiHomeLinks = `## a work
=> /constructions CONSTRUCTIONS — light, material and feedback
=> /portfolio my portfolio

## play
String happens between people on the site. play it in your browser or over SSH; Gemini introduces it.
=> /string how to play String

## write
write with a client certificate if you want a reply to find you here. come back with the same certificate to read it. without one, include an email address if you want an answer.
=> /dm write to seb (private)
=> /mail check for a reply

=> /help other ways onward
=> https://cbassuarez.com/ the website
`

const geminiMoreLinks = `
## elsewhere
=> /board lines people left
=> /board/post leave a line (seb approves it first)
=> /feed recent activity
=> /room the anteroom, right now
=> /works works
=> /contact other ways to reach me
=> /version website build
=> /humans humans.txt
`

// writeGeminiHeader writes a Gemini status line: "<code> <meta>\r\n".
func writeGeminiHeader(w io.Writer, code int, meta string) {
	fmt.Fprintf(w, "%02d %s\r\n", code, meta)
}
