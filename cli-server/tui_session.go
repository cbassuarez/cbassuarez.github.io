package main

// The ssh session: the key loop, background results, the tick that develops
// a chosen mark or advances a tool, and the pieces that take the whole
// terminal for a while (String, writing a message).

import (
	"encoding/base64"
	"fmt"
	"io"
	"math"
	"strings"
	"sync"
	"time"

	"github.com/gliderlabs/ssh"
)

const (
	tuiIdleLimit = 20 * time.Minute
	tuiFPS       = 12
)

// screenWriter sends only the lines that changed since the last frame.
type screenWriter struct {
	w    io.Writer
	prev []string
}

func (sw *screenWriter) draw(lines []string) {
	var b strings.Builder
	if sw.prev == nil {
		b.WriteString("\x1b[H\x1b[2J")
	}
	for i, l := range lines {
		if sw.prev != nil && i < len(sw.prev) && sw.prev[i] == l {
			continue
		}
		fmt.Fprintf(&b, "\x1b[%d;1H%s\x1b[K", i+1, l)
	}
	if len(sw.prev) > len(lines) {
		fmt.Fprintf(&b, "\x1b[%d;1H\x1b[J", len(lines)+1)
	}
	sw.prev = append([]string(nil), lines...)
	if b.Len() > 0 {
		io.WriteString(sw.w, b.String())
	}
}

// reset forces a full redraw, after something else has used the screen.
func (sw *screenWriter) reset() { sw.prev = nil }

// toolTicks advance a tool's screen (a playing clip); true means redraw.
var toolTicks = map[string]func(m *tuiModel, s *screen, dt float64) bool{}

// tick advances whatever moves on the current screen; true means redraw.
func (m *tuiModel) tick(dt float64) bool {
	if m.walkRoom != nil {
		// A socket alone doesn't mean the listener has started the walk.
		// Leave other screens alone if the visitor already pressed Escape.
		if m.top().kind == "walk" && m.walkRoom.walkPlaying() {
			m.pop()
			m.status = ""
			return true
		}
		label := m.walkRoom.walkLabel()
		if label != m.lastWalk {
			m.lastWalk = label
			return true
		}
	}
	s := m.top()
	if s.kind == "home" {
		return m.theMarks().develop(m.sel)
	}
	if t, ok := toolTicks[s.kind]; ok {
		return t(m, s, dt)
	}
	return false
}

func runPortfolioTUI(s ssh.Session, c *Content, v Visitor, keys <-chan string) {
	runTUI(s, c, v, keys, false)
}
func runLetterTUI(s ssh.Session, c *Content, v Visitor, keys <-chan string) {
	runTUI(s, c, v, keys, true)
}
func runTUI(s ssh.Session, c *Content, v Visitor, keys <-chan string, letter bool, tool ...string) {
	pty, _, _ := s.Pty()
	if letter && (pty.Term == "dumb" || pty.Window.Width < 24 || pty.Window.Height < 10) {
		fmt.Fprint(crlfWriter{s}, c.Letter()+"\nplain reading edition. interactive reading needs an ANSI terminal, at least 24 columns and 10 rows.\n")
		return
	}
	var m *tuiModel
	if letter {
		text := FallbackLetter
		if c.mu.TryLock() {
			if c.letter != "" {
				text = c.letter
			}
			c.mu.Unlock()
		}
		m = newLetterModel(text, pty.Window.Width, pty.Window.Height)
	} else {
		m = newTUIModel(c.Portfolio("portfolio"), c.Portfolio("portfolio-nus"), pty.Window.Width, pty.Window.Height)
	}
	runModel(s, c, v, keys, m, tool...)
}

func runModel(s ssh.Session, c *Content, v Visitor, keys <-chan string, m *tuiModel, tool ...string) {
	_, winCh, _ := s.Pty()
	m.c, m.v = c, v
	m.browserOpener = browserOpenerCommand(s.Command())
	defer func() {
		m.endWalk()
		if m.tenneyRoom != nil {
			m.tenneyRoom.Close()
		}
	}()
	m.clock = time.Now
	m.later = make(chan func(), 16)
	m.done = make(chan struct{})
	defer close(m.done)
	if len(tool) > 0 && tool[0] == "tenney" {
		openTenneyDemo(m)
	}
	if len(tool) > 0 && tool[0] == "continuonet" {
		openContinuoWith(m, tool[1:])
	}
	fmt.Fprint(s, "\x1b[?1049h"+bg(16)+fg(colWhite)+"\x1b[?25l\x1b[2J")
	defer fmt.Fprint(s, sgrReset+"\x1b[?25h\x1b[?1049l"+tuiText.Bye+"\r\n")
	graphics := newTerminalGraphics(s)
	defer graphics.Close()
	var graphicsChanged <-chan struct{}
	if m.letterMode || m.blogMode {
		keys, graphicsChanged = graphics.FilterKeys(keys, m.done)
		_ = graphics.Probe()
	}
	if m.letterMode {
		go c.Letter()
	}

	var mu sync.Mutex // guards m and sw
	sw := &screenWriter{w: s}
	draw := func() {
		mu.Lock()
		defer mu.Unlock()
		m.graphicsSupported = graphics.Supported()
		lines := m.fullFrame()
		img, col, row, cols, rows := m.letterPlate()
		key := m.top().imgURL
		if p := m.nativePlate; p != nil {
			img, key = p.img, p.key
			col, row, cols, rows = m.nativePos.Col, m.nativePos.Row, m.nativePos.Columns, m.nativePos.Rows
		}
		if img == nil {
			_ = graphics.Clear()
		}
		sw.draw(lines)
		if img != nil {
			_ = graphics.Draw(key, img, terminalImagePlacement{Row: row, Col: col + m.railWidth(), Columns: cols, Rows: rows})
		}
	}
	draw()

	idle := time.NewTimer(tuiIdleLimit)
	defer idle.Stop()
	tick := time.NewTicker(time.Second / tuiFPS)
	defer tick.Stop()
	lastTick := time.Now()
	for {
		select {
		case key, ok := <-keys:
			if !ok {
				return
			}
			idle.Reset(tuiIdleLimit)
			mu.Lock()
			m.handle(key)
			quit, intent := m.quit, m.intent
			m.intent = nil
			mu.Unlock()
			if quit {
				return
			}
			if intent != nil {
				modal := intent.kind != "copy" && intent.kind != "open-browser"
				if modal {
					_ = graphics.Clear()
				}
				m.perform(intent, s, c, v, keys, &mu)
				if modal {
					mu.Lock()
					sw.reset()
					mu.Unlock()
				}
			}
			draw()
		case apply := <-m.later:
			mu.Lock()
			apply()
			mu.Unlock()
			draw()
		case now := <-tick.C:
			dt := math.Min(now.Sub(lastTick).Seconds(), 0.25)
			lastTick = now
			mu.Lock()
			moved := m.tick(dt)
			mu.Unlock()
			if moved {
				draw()
			}
		case win, ok := <-winCh:
			if !ok {
				winCh = nil
				continue
			}
			mu.Lock()
			m.resize(win.Width, win.Height)
			_ = graphics.Clear()
			sw.reset()
			mu.Unlock()
			draw()
		case <-graphicsChanged:
			draw()
		case <-s.Context().Done():
			return
		case <-idle.C:
			return
		}
	}
}

// perform does what needs the ssh session itself: copying to the visitor's
// clipboard, and the pieces that take over the terminal.
func (m *tuiModel) perform(in *tuiIntent, s ssh.Session, c *Content, v Visitor, keys <-chan string, mu *sync.Mutex) {
	switch in.kind {
	case "open-browser":
		// SSH extended-data stderr stays separate from terminal rendering.
		// Only the explicitly enabled local launcher interprets this request.
		if m.browserOpener {
			if err := writeBrowserOpenRequest(s.Stderr(), in.text); err != nil {
				mu.Lock()
				m.status = "could not send the browser request; try configure sound again."
				mu.Unlock()
			}
		}
	case "copy":
		fmt.Fprint(s, "\x1b]52;c;"+base64.StdEncoding.EncodeToString([]byte(in.text))+"\x07")
		mu.Lock()
		m.status = tuiText.Copied
		mu.Unlock()
	case "string":
		fmt.Fprint(s, "\x1b[2J\x1b[H")
		reason := playStringInLetter(s, c, v, keys)
		latest, _, _ := s.Pty()
		mu.Lock()
		m.resize(latest.Window.Width, latest.Window.Height)
		m.status = reason
		mu.Unlock()
		fmt.Fprint(s, "\x1b[2J")
	case "dm":
		m.runInput(s, keys, mu, dmPrompt(v), func(t string) string { return c.SendDM(v, t) })
	case "post":
		m.runInput(s, keys, mu, tuiText.WritePost, func(t string) string { return c.PostBoard(v, t) })
	case "sign":
		m.runInput(s, keys, mu, tuiText.WriteSign, func(t string) string { return c.SignGuestbook(v, "terminal visitor", t) })
	}
}

// runInput takes the screen for writing, then opens the full result for reading.
// A footer cannot hold reply/retry instructions, especially in a narrow window.
func (m *tuiModel) runInput(s ssh.Session, keys <-chan string, mu *sync.Mutex, prompt string, send func(string) string) {
	fmt.Fprint(s, bg(16)+fg(colWhite)+"\x1b[2J\x1b[H\x1b[?25h")
	text := readMessage(s, crlfWriter{s}, keys, prompt)
	result := tuiText.NothingSent
	if strings.TrimSpace(text) != "" {
		result = strings.TrimSpace(send(text))
	}
	fmt.Fprint(s, "\x1b[?25l\x1b[2J")
	mu.Lock()
	m.showWriteResult(result)
	mu.Unlock()
}

func (m *tuiModel) showWriteResult(result string) {
	if result == tuiText.NothingSent {
		m.status = result
		return
	}
	m.status = ""
	resultScreen := m.sub("doc", tuiText.WriteResult)
	resultScreen.blocks = plainBlocks(result)
	m.push(resultScreen)
}
