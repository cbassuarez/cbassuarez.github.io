package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"os"
	"strconv"
	"strings"

	"github.com/cbassuarez/cbassuarez.github.io/cli-server/repl"
	"github.com/gliderlabs/ssh"
	gossh "golang.org/x/crypto/ssh"
)

// startSSHServer runs the public SSH front-end. The default visit prints the
// letter; portfolio and String can use an interactive terminal. A key is
// optional for reading, and gives messages a return identity.
func startSSHServer(ctx context.Context, cfg Config, content *Content) error {
	srv := &ssh.Server{
		Addr: cfg.SSHAddr,
		Handler: func(s ssh.Session) {
			handleSSHSession(s, content)
		},
		PasswordHandler: func(_ ssh.Context, _ string) bool {
			return true // anonymous
		},
		PublicKeyHandler: func(_ ssh.Context, _ ssh.PublicKey) bool {
			return true // anonymous
		},
		// Visitors without a key get in without a password prompt: this
		// answers keyboard-interactive with no questions, which OpenSSH tries
		// before falling back to asking for a password.
		KeyboardInteractiveHandler: func(_ ssh.Context, _ gossh.KeyboardInteractiveChallenge) bool {
			return true
		},
		// Portfolio, String and terminal message input need raw keys. Plain
		// requests also work without a PTY; terminal output uses CRLF.
		PtyCallback: func(_ ssh.Context, _ ssh.Pty) bool {
			return true
		},
	}

	loadedAny := false
	for _, path := range cfg.SSHHostKeys {
		if path == "" {
			continue
		}
		if _, err := os.Stat(path); err != nil {
			log.Printf("ssh: host key %q unavailable: %v", path, err)
			continue
		}
		if err := srv.SetOption(ssh.HostKeyFile(path)); err != nil {
			log.Printf("ssh: failed to load host key %q: %v", path, err)
			continue
		}
		loadedAny = true
		log.Printf("ssh: loaded host key %q", path)
	}
	if !loadedAny {
		log.Printf("ssh: no host key loaded; gliderlabs/ssh will generate an ephemeral one (clients will see a key change on every restart)")
	}

	go func() {
		<-ctx.Done()
		_ = srv.Close()
	}()

	log.Printf("ssh: listening on %s", cfg.SSHAddr)
	err := srv.ListenAndServe()
	if err == ssh.ErrServerClosed {
		return nil
	}
	return err
}

func handleSSHSession(s ssh.Session, content *Content) {
	var key []byte
	if pk := s.PublicKey(); pk != nil {
		key = pk.Marshal()
	}
	visitor := NewVisitor("ssh", key, s.RemoteAddr(), content.RelaySecret)
	_, _, isPty := s.Pty()
	var out io.Writer = s
	if isPty {
		out = crlfWriter{s}
	}

	if action, text, isStatus := parseStatusCommand(s.RawCommand()); isStatus {
		switch action {
		case "":
			fmt.Fprint(out, content.RenderStatus())
		case "help", "--help", "-h":
			io.WriteString(out, statusHelp)
		case "set":
			if text == "" {
				text = readMessage(s, out, ptyKeys(s, isPty), "your public status line (up to 500 characters). this replaces the previous line.")
			}
			fmt.Fprint(out, content.SetStatus(visitor, text, false))
		case "clear":
			if text != "" {
				io.WriteString(out, statusHelp)
				return
			}
			fmt.Fprint(out, content.SetStatus(visitor, "", true))
		default:
			io.WriteString(out, statusHelp)
		}
		return
	}
	args := strings.Fields(strings.TrimSpace(strings.Join(s.Command(), " ")))
	if len(args) > 0 && strings.EqualFold(args[0], "blog") {
		serveBlog(s, content, visitor, out, args[1:])
		return
	}
	if strings.EqualFold(s.User(), "blog") {
		serveBlog(s, content, visitor, out, args)
		return
	}
	if len(args) == 0 {
		// ssh portfolio@ssh.cbassuarez.com: no command, so OpenSSH asks for a
		// terminal by default, and the portfolio opens interactive.
		if strings.EqualFold(s.User(), "portfolio") {
			if isPty {
				runPortfolioTUI(s, content, visitor, startKeys(s, s.Context().Done()))
				return
			}
			fmt.Fprint(out, gemtextToText(content.Portfolio("portfolio")))
			return
		}
		if isPty {
			runLetterTUI(s, content, visitor, startKeys(s, s.Context().Done()))
			return
		}
		fmt.Fprint(out, content.Letter())
		return
	}
	switch strings.ToLower(args[0]) {
	case "letter":
		if isPty {
			runLetterTUI(s, content, visitor, startKeys(s, s.Context().Done()))
			return
		}
		fmt.Fprint(out, content.Letter())
	case "repl":
		handleSSHRepl(s, content, args[1:]) // binary WAV on stdout: never CRLF-translated
	case "continuonet", "continuo":
		if isPty {
			runTUI(s, content, visitor, startKeys(s, s.Context().Done()), false, append([]string{"continuonet"}, args[1:]...)...)
			return
		}
		handleSSHContinuo(s, args[1:]) // WAV on stdout: never CRLF-translated
	case "tenney":
		if isPty {
			runTUI(s, content, visitor, startKeys(s, s.Context().Done()), false, "tenney")
			return
		}
		fmt.Fprint(out, "Tenney · a small just-intonation instrument.\n\nFor Configure to open your default browser directly:\ncurl -fsSL https://cbassuarez.com/ssh-portfolio | bash -s -- tenney\n\nPress s to configure sound, then enable sound in the browser.\nNothing opens when you enter Tenney. Nothing is installed.\nConfigure stays on the current terminal screen; there is no nested configuration menu.\nPlay with arrows, space, c (interval) and e (compare equal temperament).\nThe sound tab closes its connection when the SSH visit ends.\n")
	case "string":
		if isPty {
			playString(s, content, visitor, startKeys(s, s.Context().Done()))
			return
		}
		fmt.Fprint(out, content.renderString()+"\nto play it from here:  ssh -t ssh.cbassuarez.com string\n")
	case "post":
		fmt.Fprint(out, content.PostBoard(visitor, readMessage(s, out, ptyKeys(s, isPty), "a line for the board. seb approves it first; then it fades over ten days.")))
	case "dm":
		text := readMessage(s, out, ptyKeys(s, isPty), dmPrompt(visitor))
		if strings.TrimSpace(text) == "" {
			fmt.Fprint(out, "nothing sent.\n")
			return
		}
		fmt.Fprint(out, content.SendDM(visitor, text))
	case "mail":
		fmt.Fprint(out, content.RenderMail(visitor))
	case "delete":
		if len(args) < 3 {
			fmt.Fprint(out, content.DeleteMessage(visitor, "", ""))
			return
		}
		fmt.Fprint(out, content.DeleteMessage(visitor, strings.ToLower(args[1]), args[2]))
	case "sign":
		name := strings.Join(args[1:], " ")
		fmt.Fprint(out, content.SignGuestbook(visitor, name, readMessage(s, out, ptyKeys(s, isPty), "one line for the guestbook.")))
	case "inbox":
		if len(args) == 1 {
			fmt.Fprint(out, content.RenderInbox(visitor))
			return
		}
		id := ""
		if len(args) > 2 {
			id = args[2]
		}
		text := ""
		if strings.ToLower(args[1]) == "reply" && id != "" {
			text = readMessage(s, out, ptyKeys(s, isPty), "your reply.")
		}
		fmt.Fprint(out, content.InboxAction(visitor, strings.ToLower(args[1]), id, text))
	case "portfolio":
		if isPty && (len(args) == 1 || browserOpenerCommand(args)) {
			runPortfolioTUI(s, content, visitor, startKeys(s, s.Context().Done()))
			return
		}
		name := "portfolio"
		if len(args) > 1 && strings.ToLower(args[1]) == "nus" {
			name = "portfolio-nus"
		}
		fmt.Fprint(out, "(interactive: ssh portfolio@ssh.cbassuarez.com)\n\n"+gemtextToText(content.Portfolio(name)))
	case "whoami":
		if visitor.Credential == "" {
			fmt.Fprint(out, "you connected without a key.\n")
			return
		}
		fmt.Fprintf(out, "this server knows your key as:\n%s\n(a hash of your public key; the key itself is never stored)\n", visitor.Credential)
	default:
		fmt.Fprint(out, content.RenderPage(args[0]))
	}
}

// crlfWriter turns \n into \r\n for terminal (PTY) sessions.
type crlfWriter struct{ w io.Writer }

func (c crlfWriter) Write(p []byte) (int, error) {
	if _, err := c.w.Write([]byte(strings.ReplaceAll(strings.ReplaceAll(string(p), "\r\n", "\n"), "\n", "\r\n"))); err != nil {
		return 0, err
	}
	return len(p), nil
}

const messageInputMax = 8 * 1024

// ptyKeys starts the session's key reader only when there is a terminal.
func ptyKeys(s ssh.Session, isPty bool) <-chan string {
	if !isPty {
		return nil
	}
	return startKeys(s, s.Context().Done())
}

// readMessage reads what the visitor writes. Without a terminal (keys == nil,
// the normal `ssh host dm`), stdin is read to EOF: type and press ctrl-d, or
// pipe a file. With a terminal the session is raw, so this echoes and edits
// as keys arrive.
func readMessage(s ssh.Session, out io.Writer, keys <-chan string, prompt string) string {
	if keys == nil {
		fmt.Fprintf(s.Stderr(), "%s\nend with ctrl-d on a new line.\n", prompt)
		body, _ := io.ReadAll(io.LimitReader(s, messageInputMax))
		return string(body)
	}
	fmt.Fprintf(out, "%s\nend with ctrl-d. ctrl-c cancels.\n", prompt)
	var text []rune
	for key := range keys {
		if len(text) >= messageInputMax {
			break
		}
		switch key {
		case "\x04": // ctrl-d
			fmt.Fprint(s, "\r\n")
			return string(text)
		case "\x03": // ctrl-c
			fmt.Fprint(s, "\r\ncancelled.\r\n")
			return ""
		case "\r", "\n":
			text = append(text, '\n')
			fmt.Fprint(s, "\r\n")
		case "\x7f", "\x08": // backspace
			if len(text) > 0 && text[len(text)-1] != '\n' {
				text = text[:len(text)-1]
				fmt.Fprint(s, "\b \b")
			}
		default:
			if r := []rune(key); len(r) == 1 && r[0] >= 0x20 {
				text = append(text, r[0])
				fmt.Fprint(s, key)
			}
		}
	}
	return string(text)
}

// handleSSHRepl renders a patch on stdin (or a hash arg) into a WAV stream.
//
//	ssh ssh.cbassuarez.com repl < patch.txt | mpv -
//	ssh ssh.cbassuarez.com repl <hash>     | mpv -
//	ssh ssh.cbassuarez.com repl --bars 16 < patch.txt | mpv -
//	ssh ssh.cbassuarez.com repl --help
func handleSSHRepl(s ssh.Session, content *Content, args []string) {
	bars := repl.DefaultBars
	var hashArg string
	wantHelp := false
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "--help" || a == "-h":
			wantHelp = true
		case a == "--bars" && i+1 < len(args):
			n, err := strconv.Atoi(args[i+1])
			if err == nil && n > 0 {
				bars = n
			}
			i++
		case strings.HasPrefix(a, "--bars="):
			n, err := strconv.Atoi(strings.TrimPrefix(a, "--bars="))
			if err == nil && n > 0 {
				bars = n
			}
		case strings.HasPrefix(a, "v0.") || strings.HasPrefix(a, "v1.") || strings.HasPrefix(a, "#"):
			hashArg = a
		default:
			// Unknown args are reserved; surface a hint on stderr.
			fmt.Fprintf(s.Stderr(), "repl: unknown arg %q (try --help)\n", a)
		}
	}
	if wantHelp {
		fmt.Fprint(s.Stderr(), replHelpText())
		return
	}

	var patchText string
	if hashArg != "" {
		text, err := repl.DecodeHash(hashArg)
		if err != nil {
			fmt.Fprintf(s.Stderr(), "repl: couldn't decode hash: %v\n", err)
			return
		}
		patchText = text
	} else {
		body, err := io.ReadAll(io.LimitReader(s, 64*1024))
		if err != nil {
			fmt.Fprintf(s.Stderr(), "repl: couldn't read stdin: %v\n", err)
			return
		}
		patchText = string(body)
	}
	if strings.TrimSpace(patchText) == "" {
		fmt.Fprint(s.Stderr(), "repl: no patch given. pipe a patch on stdin or pass a v1.<hash> arg.\nrun `ssh ssh.cbassuarez.com repl --help` for the full usage.\n")
		return
	}

	wav, err := repl.Render(patchText, content.SampleBank(), repl.RenderOptions{Bars: bars})
	if err != nil {
		// Parse errors come through here too.
		fmt.Fprintf(s.Stderr(), "repl: %v\n", err)
		return
	}
	if _, err := s.Write(wav); err != nil {
		log.Printf("repl: write: %v", err)
	}
}

func replHelpText() string {
	return `cbassuarez repl — make music from the command line.

usage:
  ssh ssh.cbassuarez.com repl < patch.txt          render stdin, stream WAV on stdout
  ssh ssh.cbassuarez.com repl --bars 16 < patch    render N bars (default 8, max ~30)
  ssh ssh.cbassuarez.com repl <v1.hash>            render a previously-shared patch
  ssh ssh.cbassuarez.com repl --help               this message

pipe to a local audio player:
  ssh ssh.cbassuarez.com repl < patch.txt | mpv -
  ssh ssh.cbassuarez.com repl < patch.txt | ffplay -nodisp -autoexit -
  ssh ssh.cbassuarez.com repl < patch.txt | sox -t wav - -d
  ssh ssh.cbassuarez.com repl < patch.txt > out.wav    && play it later

the DSL is the same one the browser REPL speaks. ` +
		`a tiny example:

  tempo 110
  meter 4/4

  string  A3   C4   E4   G4
  force   f    mf   p    f
  decay   4
  crush   8

  sample  snm-*&30  .  .  .
  every   2 bars

see https://cbassuarez.com/labs/repl for the full language and the 300-sample bank.

output: 22050 Hz stereo 16-bit WAV.
`
}
