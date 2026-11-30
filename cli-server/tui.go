package main

// ssh portfolio@ssh.cbassuarez.com: the portfolio as an interactive TUI.
//
// It follows nus's Broadsheet rules: rules, not boxes; hierarchy by weight and
// case, never by colour; the selection is a shape (› and reverse video), so it
// reads the same in any terminal theme. No colour at all. Content comes from
// the same .gmi files as curl and Gemini.

import (
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gliderlabs/ssh"
)

// ── gemtext as a document ────────────────────────────────────────────────

type gemBlock struct {
	kind string // text, link, pre, item, quote, sub, blank
	text string
	url  string
}

type gemSection struct {
	heading string
	blocks  []gemBlock
}

type gemDoc struct {
	title    string
	intro    []gemBlock
	sections []gemSection
}

func parseGemDoc(src string) gemDoc {
	var doc gemDoc
	add := func(b gemBlock) {
		if len(doc.sections) == 0 {
			doc.intro = append(doc.intro, b)
		} else {
			last := &doc.sections[len(doc.sections)-1]
			last.blocks = append(last.blocks, b)
		}
	}
	pre := false
	for _, raw := range strings.Split(strings.ReplaceAll(src, "\r", ""), "\n") {
		if strings.HasPrefix(raw, "```") {
			pre = !pre
			continue
		}
		if pre {
			add(gemBlock{kind: "pre", text: raw})
			continue
		}
		line := strings.TrimRight(raw, " \t")
		switch {
		case line == "":
			add(gemBlock{kind: "blank"})
		case strings.HasPrefix(line, "### "):
			add(gemBlock{kind: "sub", text: strings.TrimSpace(line[4:])})
		case strings.HasPrefix(line, "## "):
			doc.sections = append(doc.sections, gemSection{heading: strings.TrimSpace(line[3:])})
		case strings.HasPrefix(line, "# "):
			if doc.title == "" {
				doc.title = strings.TrimSpace(line[2:])
			} else {
				doc.sections = append(doc.sections, gemSection{heading: strings.TrimSpace(line[2:])})
			}
		case strings.HasPrefix(line, "=>"):
			fields := spaceRun.Split(strings.TrimSpace(line[2:]), -1)
			url := fields[0]
			if strings.HasPrefix(url, "/") {
				url = geminiHost + url
			}
			label := strings.Join(fields[1:], " ")
			if label == "" {
				label = url
			}
			add(gemBlock{kind: "link", text: label, url: url})
		case strings.HasPrefix(line, "* "):
			add(gemBlock{kind: "item", text: line[2:]})
		case strings.HasPrefix(line, ">"):
			add(gemBlock{kind: "quote", text: strings.TrimSpace(line[1:])})
		default:
			add(gemBlock{kind: "text", text: line})
		}
	}
	return doc
}

// ── styling (weight, case and shape only) ────────────────────────────────

const (
	sgrReset   = "\x1b[0m"
	sgrBold    = "\x1b[1m"
	sgrDim     = "\x1b[2m"
	sgrUnder   = "\x1b[4m"
	sgrReverse = "\x1b[7m"
)

var ansiSeq = regexp.MustCompile("\x1b\\[[0-9;?]*[A-Za-z]|\x1b\\]8;;[^\x1b]*\x1b\\\\")

// visibleWidth is the on-screen width of a styled line.
func visibleWidth(s string) int {
	return utf8.RuneCountInString(ansiSeq.ReplaceAllString(s, ""))
}

// link makes text clickable in terminals that support OSC 8, and leaves it as
// plain text in those that don't.
func link(url, text string) string {
	return "\x1b]8;;" + url + "\x1b\\" + text + "\x1b]8;;\x1b\\"
}

func clip(s string, width int) string {
	if width <= 0 {
		return ""
	}
	if utf8.RuneCountInString(s) <= width {
		return s
	}
	r := []rune(s)
	if width <= 1 {
		return string(r[:width])
	}
	return string(r[:width-1]) + "…"
}

// hardWrap breaks an unbreakable string (a URL) into width-sized pieces.
func hardWrap(s string, width int) []string {
	r := []rune(s)
	if width < 1 {
		width = 1
	}
	var out []string
	for len(r) > width {
		out = append(out, string(r[:width]))
		r = r[width:]
	}
	return append(out, string(r))
}

// renderBlocks lays blocks out at width, each line already styled.
func renderBlocks(blocks []gemBlock, width int) []string {
	var out []string
	for _, b := range blocks {
		switch b.kind {
		case "blank":
			if len(out) > 0 && out[len(out)-1] != "" {
				out = append(out, "")
			}
		case "text":
			out = append(out, wrapWords(b.text, width, "", "")...)
		case "sub":
			out = append(out, sgrBold+clip(b.text, width)+sgrReset)
		case "item":
			out = append(out, wrapWords(b.text, width, "• ", "  ")...)
		case "quote":
			out = append(out, wrapWords(b.text, width, "| ", "| ")...)
		case "pre":
			out = append(out, clip(b.text, width))
		case "link":
			for i, l := range wrapWords(b.text, width-2, "", "") {
				prefix := "→ "
				if i > 0 {
					prefix = "  "
				}
				out = append(out, prefix+link(b.url, sgrUnder+l+sgrReset))
			}
			for _, piece := range hardWrap(b.url, width-2) {
				out = append(out, "  "+sgrDim+link(b.url, piece)+sgrReset)
			}
		}
	}
	for len(out) > 0 && out[len(out)-1] == "" {
		out = out[:len(out)-1]
	}
	return out
}

// ── the model ────────────────────────────────────────────────────────────

type tuiView int

const (
	viewHome tuiView = iota
	viewEntry
	viewCase
)

type tuiModel struct {
	doc, caseDoc gemDoc
	view         tuiView
	sel          int
	scroll       int
	w, h         int
	quit         bool
	action       string            // "string" or "dm": run by the session loop
	live         map[string]string // section heading -> live lines, filled on open
	status       string
}

func newTUIModel(portfolio, caseStudy string, w, h int) *tuiModel {
	return &tuiModel{doc: parseGemDoc(portfolio), caseDoc: parseGemDoc(caseStudy), w: w, h: h, live: map[string]string{}}
}

func (m *tuiModel) current() gemSection {
	if m.sel >= 0 && m.sel < len(m.doc.sections) {
		return m.doc.sections[m.sel]
	}
	return gemSection{}
}

func (m *tuiModel) isNus() bool  { return strings.HasPrefix(m.current().heading, "nus") }
func (m *tuiModel) isLive() bool { return strings.HasPrefix(m.current().heading, "live surfaces") }

// inner is the usable width: the terminal (at least 20 columns) minus a
// one-column margin each side. Body and frame both lay out to it.
func (m *tuiModel) inner() int {
	w := m.w
	if w < 20 {
		w = 20
	}
	return w - 2
}

func (m *tuiModel) bodyHeight() int {
	if h := m.h - 5; h > 1 {
		return h
	}
	return 1
}

func (m *tuiModel) body() []string {
	width := m.inner()
	hint := func(key, rest string) []string {
		lines := wrapWords(key+" "+rest, width, "", "")
		if len(lines) > 0 && strings.HasPrefix(lines[0], key) {
			lines[0] = sgrBold + key + sgrReset + strings.TrimPrefix(lines[0], key)
		}
		return append([]string{""}, lines...)
	}
	switch m.view {
	case viewEntry:
		sec := m.current()
		lines := renderBlocks(sec.blocks, width)
		if extra := m.live[sec.heading]; extra != "" {
			lines = append(lines, "", sgrBold+"RIGHT NOW"+sgrReset)
			lines = append(lines, wrapWords(extra, width, "", "")...)
		}
		if m.isNus() {
			lines = append(lines, hint("press c", "for the full case study, here.")...)
		}
		if m.isLive() {
			lines = append(lines, hint("press s", "to play String from this terminal; browsers hear you.")...)
		}
		return lines
	case viewCase:
		lines := renderBlocks(m.caseDoc.intro, width)
		for _, sec := range m.caseDoc.sections {
			lines = append(lines, "", sgrBold+strings.ToUpper(clip(sec.heading, width))+sgrReset)
			lines = append(lines, renderBlocks(sec.blocks, width)...)
		}
		return lines
	}
	return nil
}

func (m *tuiModel) maxScroll() int {
	if n := len(m.body()) - m.bodyHeight(); n > 0 {
		return n
	}
	return 0
}

// handle applies one key. Unknown keys do nothing.
func (m *tuiModel) handle(key string) {
	m.status = ""
	switch key {
	case "q", "\x03", "\x04":
		m.quit = true
		return
	case "m":
		m.action = "dm"
		return
	}
	switch m.view {
	case viewHome:
		switch key {
		case "\x1b[A", "\x1bOA", "k":
			if m.sel > 0 {
				m.sel--
			}
		case "\x1b[B", "\x1bOB", "j", "\t":
			if m.sel < len(m.doc.sections)-1 {
				m.sel++
			}
		case "\r", "\n", "\x1b[C", "\x1bOC", "l", " ":
			m.view, m.scroll, m.action = viewEntry, 0, "open"
		default:
			if len(key) == 1 && key[0] >= '1' && key[0] <= '9' {
				if n := int(key[0] - '1'); n < len(m.doc.sections) {
					m.sel, m.view, m.scroll, m.action = n, viewEntry, 0, "open"
				}
			}
		}
	case viewEntry, viewCase:
		switch key {
		case "\x1b", "\x1b[D", "\x1bOD", "h", "\x7f", "\x08":
			if m.view == viewCase {
				m.view = viewEntry
			} else {
				m.view = viewHome
			}
			m.scroll = 0
		case "\x1b[A", "\x1bOA", "k":
			m.scroll--
		case "\x1b[B", "\x1bOB", "j", "\r":
			m.scroll++
		case " ", "\x1b[6~", "f":
			m.scroll += m.bodyHeight() - 1
		case "b", "\x1b[5~":
			m.scroll -= m.bodyHeight() - 1
		case "g", "\x1b[H":
			m.scroll = 0
		case "G", "\x1b[F":
			m.scroll = m.maxScroll()
		case "c":
			if m.view == viewEntry && m.isNus() {
				m.view, m.scroll = viewCase, 0
			}
		case "s":
			if m.view == viewEntry && m.isLive() {
				m.action = "string"
			}
		}
	}
	if m.scroll > m.maxScroll() {
		m.scroll = m.maxScroll()
	}
	if m.scroll < 0 {
		m.scroll = 0
	}
}

func rule(width int) string { return strings.Repeat("─", width) }

// frame draws the whole screen: header, rule, body, rule, keys. Every line is
// at most m.w wide, and there are at most m.h lines.
func (m *tuiModel) frame() []string {
	w, h := m.w, m.h
	if w < 20 {
		w = 20
	}
	if h < 8 {
		h = 8
	}
	pad := " "
	inner := m.inner()
	var title, keys string
	var body []string

	switch m.view {
	case viewHome:
		title = m.doc.title
		keys = "↑↓ move · enter open · 1–9 jump · m write to me · q quit"
		intro := renderBlocks(firstParagraph(m.doc.intro), inner)
		listRoom := h - 5 - len(m.doc.sections) - 1
		if listRoom < 0 {
			listRoom = 0
		}
		if len(intro) > listRoom {
			intro = intro[:listRoom]
		}
		body = append(body, intro...)
		if len(intro) > 0 {
			body = append(body, "")
		}
		for i, sec := range m.doc.sections {
			label := clip(fmt.Sprintf("%d  %s", i+1, sec.heading), inner-2)
			if i == m.sel {
				row := "› " + label
				row += strings.Repeat(" ", inner-utf8.RuneCountInString(row))
				body = append(body, sgrReverse+row+sgrReset)
			} else {
				body = append(body, "  "+label)
			}
		}
	case viewEntry:
		title = "portfolio › " + m.current().heading
		keys = "↑↓ scroll · esc back · m write to me · q quit"
		if m.isNus() {
			keys = "↑↓ scroll · c case study · esc back · q quit"
		}
		if m.isLive() {
			keys = "↑↓ scroll · s play String · esc back · q quit"
		}
		all := m.body()
		end := m.scroll + m.bodyHeight()
		if end > len(all) {
			end = len(all)
		}
		body = all[m.scroll:end]
	case viewCase:
		title = "portfolio › nus › case study"
		keys = "↑↓ scroll · space page · esc back · q quit"
		all := m.body()
		end := m.scroll + m.bodyHeight()
		if end > len(all) {
			end = len(all)
		}
		body = all[m.scroll:end]
	}

	position := ""
	if m.view != viewHome && m.maxScroll() > 0 {
		position = fmt.Sprintf("%d%%", m.scroll*100/m.maxScroll())
	}
	if m.status != "" {
		keys = m.status
	}

	lines := []string{pad + sgrBold + clip(title, inner) + sgrReset, pad + rule(inner)}
	for _, l := range body {
		lines = append(lines, pad+l)
	}
	for len(lines) < h-2 {
		lines = append(lines, "")
	}
	lines = lines[:h-2]
	footer := clip(keys, inner-utf8.RuneCountInString(position)-1)
	gap := inner - utf8.RuneCountInString(footer) - utf8.RuneCountInString(position)
	if gap < 1 {
		gap = 1
	}
	lines = append(lines, pad+rule(inner), pad+sgrDim+footer+strings.Repeat(" ", gap)+position+sgrReset)
	return lines
}

func firstParagraph(blocks []gemBlock) []gemBlock {
	for i, b := range blocks {
		if b.kind == "text" {
			return blocks[i : i+1]
		}
	}
	return nil
}

// ── the session ──────────────────────────────────────────────────────────

const tuiIdleLimit = 20 * time.Minute

func drawFrame(s ssh.Session, lines []string) {
	fmt.Fprint(s, "\x1b[H"+strings.Join(lines, "\x1b[K\r\n")+"\x1b[K\x1b[J")
}

func runPortfolioTUI(s ssh.Session, c *Content, v Visitor, keys <-chan string) {
	pty, winCh, _ := s.Pty()
	m := newTUIModel(c.Portfolio("portfolio"), c.Portfolio("portfolio-nus"), pty.Window.Width, pty.Window.Height)
	enter := func() { fmt.Fprint(s, "\x1b[?1049h\x1b[?25l\x1b[2J") }
	leave := func() { fmt.Fprint(s, "\x1b[?25h\x1b[?1049l") }
	enter()
	defer leave()
	drawFrame(s, m.frame())

	idle := time.NewTimer(tuiIdleLimit)
	defer idle.Stop()
	for {
		select {
		case key, ok := <-keys:
			if !ok {
				return
			}
			idle.Reset(tuiIdleLimit)
			m.handle(key)
			if m.quit {
				return
			}
			switch m.action {
			case "open":
				if m.isLive() {
					m.live[m.current().heading] = liveSummary(c)
				}
			case "string":
				fmt.Fprint(s, "\x1b[2J\x1b[H")
				playString(s, c, v, keys)
				fmt.Fprint(s, "\x1b[2J")
			case "dm":
				fmt.Fprint(s, "\x1b[2J\x1b[H\x1b[?25h")
				text := readMessage(s, crlfWriter{s}, keys, "write to seb. only seb reads it.")
				result := "nothing sent."
				if strings.TrimSpace(text) != "" {
					result = strings.TrimSpace(c.SendDM(v, text))
				}
				fmt.Fprint(s, "\x1b[?25l\x1b[2J")
				m.status = strings.ReplaceAll(result, "\n", " ")
			}
			m.action = ""
			drawFrame(s, m.frame())
		case win, ok := <-winCh:
			if !ok {
				winCh = nil
				continue
			}
			m.w, m.h = win.Width, win.Height
			m.handle("")
			fmt.Fprint(s, "\x1b[2J")
			drawFrame(s, m.frame())
		case <-idle.C:
			return
		}
	}
}

// liveSummary is what's happening right now, for the live surfaces entry.
func liveSummary(c *Content) string {
	room := strings.TrimSpace(strings.SplitN(c.renderRoom(), "\n", 2)[0])
	board := c.RenderBoard()
	posts := strings.Count(board, "\n  20") // one dated line per post
	return fmt.Sprintf("%s the board has %d line%s up.", room, posts, plural(posts))
}
