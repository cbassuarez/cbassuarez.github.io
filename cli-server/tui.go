package main

// ssh portfolio@ssh.cbassuarez.com: the portfolio as an interactive TUI.
//
// Colours come from nus's own palette: the Blueprint cobalt for the home
// band, and one of the six Broadsheet signals per project. Content comes from
// the .gmi files (see tui_text.go for where to edit what). Links open inside
// the terminal wherever they can: images are drawn, live pieces run, the
// site's text is read here, downloads come as commands. Only web links leave,
// and those are clickable or copyable.

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gliderlabs/ssh"
)

// ── palette (xterm-256), from nus's Broadsheet tokens ─────────────────────

const (
	colCobalt   = 25  // Blueprint
	colWhite    = 231 // text on colour
	colGold     = 178 // command text, always on colCode
	colOrnament = 136 // the ornament: ≥3:1 on light and dark backgrounds
	colMuted    = 244 // rules and dividers only: never text (3.9:1 on white)
	colCode     = 236 // command background
)

// red, blue, gold, green, violet, teal: one per project, in order.
// Deep enough that white text on them is ≥4.5:1, and visible (≥3:1) as marks
// on white, black and #1e1e1e. Text itself stays in the terminal's own colour.
var signalColors = []int{131, 27, 130, 28, 98, 29}

func fg(n int) string { return fmt.Sprintf("\x1b[38;5;%dm", n) }
func bg(n int) string { return fmt.Sprintf("\x1b[48;5;%dm", n) }

const (
	sgrReset  = "\x1b[0m"
	sgrBold   = "\x1b[1m"
	sgrItalic = "\x1b[3m"
	sgrUnder  = "\x1b[4m"
)

var ansiSeq = regexp.MustCompile("\x1b\\[[0-9;?]*[A-Za-z]|\x1b\\]8;;[^\x1b]*\x1b\\\\|\x1b\\]52;[^\x07]*\x07")

// visibleWidth is the on-screen width of a styled line.
func visibleWidth(s string) int {
	return utf8.RuneCountInString(ansiSeq.ReplaceAllString(s, ""))
}

// link makes text clickable in terminals that support OSC 8.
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
	if width == 1 {
		return string(r[:1])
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

// padTo pads a styled line with spaces to a visible width.
func padTo(s string, width int) string {
	if gap := width - visibleWidth(s); gap > 0 {
		return s + strings.Repeat(" ", gap)
	}
	return s
}

// ── gemtext as a document ────────────────────────────────────────────────

type gemBlock struct {
	kind string // text, link, pre, plain, item, quote, sub, head, title, blank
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
			u := fields[0]
			if strings.HasPrefix(u, "/") {
				u = geminiHost + u
			}
			label := strings.Join(fields[1:], " ")
			if label == "" {
				label = u
			}
			add(gemBlock{kind: "link", text: label, url: u})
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

// flatten turns a whole document into one readable column.
func flatten(d gemDoc) []gemBlock {
	var out []gemBlock
	if d.title != "" {
		out = append(out, gemBlock{kind: "title", text: d.title}, gemBlock{kind: "blank"})
	}
	out = append(out, d.intro...)
	for _, s := range d.sections {
		out = append(out, gemBlock{kind: "blank"}, gemBlock{kind: "head", text: s.heading})
		out = append(out, s.blocks...)
	}
	return out
}

// plainBlocks shows server text (the board, the feed) keeping its indents.
func plainBlocks(text string) []gemBlock {
	var out []gemBlock
	for _, l := range strings.Split(strings.TrimRight(text, "\n"), "\n") {
		if strings.TrimSpace(l) == "" {
			out = append(out, gemBlock{kind: "blank"})
		} else {
			out = append(out, gemBlock{kind: "plain", text: l})
		}
	}
	return out
}

// ── links: where each one goes ───────────────────────────────────────────

type linkKind int

const (
	linkWeb       linkKind = iota // leaves the terminal
	linkHere                      // read inside the TUI
	linkPlay                      // a live piece, run here
	linkImage                     // drawn here
	linkFile                      // a download command
	linkDownloads                 // nus releases, per platform
)

var linkMarks = map[linkKind]string{linkWeb: "↗", linkHere: "→", linkPlay: "▶", linkImage: "□", linkFile: "↓", linkDownloads: "↓"}

const (
	paperGemtext = "https://cbassuarez.com/papers/concerning-human-understanding.gmi"
	nusReleases  = "https://github.com/cbassuarez/nus/releases"
)

func classifyLink(raw string) (linkKind, string) {
	u := strings.TrimSpace(raw)
	if strings.HasPrefix(u, geminiHost) {
		path := strings.TrimSuffix(strings.TrimPrefix(u, geminiHost), "/")
		switch path {
		case "/string":
			return linkPlay, "string"
		case "/dm":
			return linkPlay, "dm"
		case "/board/post":
			return linkPlay, "post"
		case "/sign":
			return linkPlay, "sign"
		case "/board":
			return linkHere, "board"
		case "/room", "/anteroom":
			return linkHere, "room"
		case "/feed":
			return linkHere, "feed"
		case "/mail":
			return linkHere, "mail"
		case "/portfolio/nus":
			return linkHere, "case"
		}
		return linkHere, "page:" + strings.TrimPrefix(path, "/")
	}
	low := strings.ToLower(u)
	path := strings.TrimSuffix(strings.SplitN(low, "?", 2)[0], "/")
	own := ownURL(u)
	switch {
	case own && isImageURL(u):
		return linkImage, u
	case own && strings.HasSuffix(path, "/portfolio/nus"):
		return linkHere, "case"
	case own && strings.HasSuffix(path, "/chu"):
		return linkHere, paperGemtext
	case own && strings.HasSuffix(path, ".gmi"):
		return linkHere, u
	case own && (strings.Contains(path, ".com/cli/") || strings.HasSuffix(path, ".com/cli")):
		return linkHere, u
	case path == nusReleases:
		return linkDownloads, u
	}
	for _, ext := range []string{".pdf", ".zip", ".dmg", ".exe", ".deb", ".tar.gz", ".txt"} {
		if strings.HasSuffix(path, ext) {
			return linkFile, u
		}
	}
	return linkWeb, u
}

// ── rendering a document ─────────────────────────────────────────────────

type docLink struct {
	label, url string
	kind       linkKind
	target     string
	first      int      // first line of the label
	plain      []string // unstyled label lines, for drawing the focus
}

type rendered struct {
	lines []string
	links []docLink
}

func renderDoc(blocks []gemBlock, width, accent int) rendered {
	var r rendered
	add := func(s string) { r.lines = append(r.lines, s) }
	for _, b := range blocks {
		switch b.kind {
		case "blank":
			if len(r.lines) > 0 && r.lines[len(r.lines)-1] != "" {
				add("")
			}
		case "title":
			for _, l := range wrapWords(b.text, width, "", "") {
				add(sgrBold + l + sgrReset)
			}
		case "head":
			add(fg(accent) + "■ " + sgrReset + sgrBold + strings.ToUpper(clip(b.text, width-2)) + sgrReset)
		case "sub":
			add(sgrBold + clip(b.text, width) + sgrReset)
		case "text":
			for _, l := range wrapWords(b.text, width, "", "") {
				add(l)
			}
		case "plain":
			indent := b.text[:len(b.text)-len(strings.TrimLeft(b.text, " "))]
			if len(indent) > width/2 {
				indent = indent[:width/2]
			}
			for _, l := range wrapWords(strings.TrimSpace(b.text), width, indent, indent+"  ") {
				add(l)
			}
		case "item":
			for i, l := range wrapWords(b.text, width-2, "", "") {
				if i == 0 {
					add(fg(accent) + "• " + sgrReset + l)
				} else {
					add("  " + l)
				}
			}
		case "quote":
			for _, l := range wrapWords(b.text, width-2, "", "") {
				add(fg(accent) + "│ " + sgrReset + sgrItalic + l + sgrReset)
			}
		case "pre":
			add(bg(colCode) + fg(colGold) + " " + clip(b.text, width-2) + " " + sgrReset)
		case "link":
			kind, target := classifyLink(b.url)
			dl := docLink{label: b.text, url: b.url, kind: kind, target: target, first: len(r.lines)}
			for i, l := range wrapWords(b.text, width-2, "", "") {
				prefix := linkMarks[kind] + " "
				if i > 0 {
					prefix = "  "
				}
				dl.plain = append(dl.plain, prefix+l)
				add(fg(accent) + prefix + sgrReset + link(b.url, sgrUnder+l+sgrReset))
			}
			r.links = append(r.links, dl)
		}
	}
	for len(r.lines) > 0 && r.lines[len(r.lines)-1] == "" {
		r.lines = r.lines[:len(r.lines)-1]
	}
	return r
}

// ── screens ──────────────────────────────────────────────────────────────

type screen struct {
	kind    string // home, doc, image, info
	title   string
	accent  int
	blocks  []gemBlock // doc
	imgURL  string     // image
	caption string     // image
	info    docLink    // info
	scroll  int
	focus   int  // focused link in a doc, -1 for none
	entry   int  // 1-based project number on a project's own page; 0 elsewhere
	rink    bool // a project's page: its mark stays beside it, as in the list
	cacheW  int
	cache   rendered
}

func (s *screen) doc(width int) rendered {
	if s.cacheW != width {
		s.cache, s.cacheW = renderDoc(s.blocks, width, s.accent), width
	}
	return s.cache
}

type tuiIntent struct {
	kind    string // section, open, copy, dm
	index   int
	target  docLink
	text    string
	replace bool // swap the open project for this one
}

type tuiModel struct {
	doc     gemDoc
	caseDoc gemDoc
	stack   []*screen
	sel     int
	w, h    int
	quit    bool
	intent  *tuiIntent
	status  string
	marks   *marks
	marksW  int
	seed    int64
	paused  bool
}

func newTUIModel(portfolio, caseStudy string, w, h int) *tuiModel {
	return &tuiModel{
		doc:     parseGemDoc(portfolio),
		caseDoc: parseGemDoc(caseStudy),
		stack:   []*screen{{kind: "home", accent: colCobalt, focus: -1}},
		w:       w,
		h:       h,
		seed:    1,
	}
}

func (m *tuiModel) top() *screen { return m.stack[len(m.stack)-1] }

func (m *tuiModel) push(s *screen) {
	s.focus = -1
	m.stack = append(m.stack, s)
	if s.kind == "doc" {
		m.autoFocus()
	}
}

func (m *tuiModel) pop() {
	if len(m.stack) > 1 {
		m.stack = m.stack[:len(m.stack)-1]
	}
}

func (m *tuiModel) width() int {
	if m.w < 24 {
		return 24
	}
	return m.w
}

func (m *tuiModel) height() int {
	if m.h < 10 {
		return 10
	}
	return m.h
}

func (m *tuiModel) inner() int { return m.width() - 2 }

func accentFor(i int) int { return signalColors[i%len(signalColors)] }

// theMarks is the marks' column for the current width (nil when too narrow).
func (m *tuiModel) theMarks() *marks {
	if m.marks == nil || m.marksW != m.width() {
		m.marks, m.marksW = newMarks(m.doc.sections, m.width(), m.seed), m.width()
	}
	return m.marks
}

// markW is the marks' column width, 0 without one.
func (m *tuiModel) markW() int {
	if mk := m.theMarks(); mk != nil {
		return mk.colW
	}
	return 0
}

// blockRows is how tall each entry is in the list: its mark's height, at least 3.
func (m *tuiModel) blockRows() int {
	if mk := m.theMarks(); mk != nil && mk.rows > 3 {
		return mk.rows
	}
	return 3
}

// contentW is the width of a screen's text. On the list and a project's page
// it's what's right of the bar, the marks' column and a two-space gap.
func (m *tuiModel) contentW(s *screen) int {
	if s.kind == "home" || s.rink {
		if w := m.markW(); w > 0 {
			return m.inner() - w - 4
		}
		return m.inner() - 2
	}
	return m.inner()
}

// headerRows is everything above a document's text: the band, the title chip
// and a blank line; on a project's page, a blank line and the chip, with the
// summary straight under it as in the list.
func (m *tuiModel) headerRows(s *screen) int { return 3 }

func (m *tuiModel) bodyHeight() int { return m.docBodyHeight(m.top()) }

func (m *tuiModel) docBodyHeight(s *screen) int {
	if n := m.height() - m.headerRows(s) - 2; n > 1 {
		return n
	}
	return 1
}

func (m *tuiModel) maxScroll() int {
	s := m.top()
	if s.kind != "doc" {
		return 0
	}
	if n := len(s.doc(m.contentW(s)).lines) - m.docBodyHeight(s); n > 0 {
		return n
	}
	return 0
}

func (m *tuiModel) clampScroll() {
	s := m.top()
	if s.kind != "doc" {
		return
	}
	if max := m.maxScroll(); s.scroll > max {
		s.scroll = max
	}
	if s.scroll < 0 {
		s.scroll = 0
	}
}

// ensureVisible scrolls so the focused link is wholly in view.
func (m *tuiModel) ensureVisible() {
	s := m.top()
	links := s.doc(m.contentW(s)).links
	if s.focus < 0 || s.focus >= len(links) {
		return
	}
	l, bh := links[s.focus], m.docBodyHeight(s)
	if last := l.first + len(l.plain) - 1; last >= s.scroll+bh {
		s.scroll = last - bh + 1
	}
	if l.first < s.scroll {
		s.scroll = l.first
	}
}

// autoFocus focuses the first link when it's on screen, so enter works at once.
func (m *tuiModel) autoFocus() {
	s := m.top()
	s.focus = -1
	if links := s.doc(m.contentW(s)).links; len(links) > 0 && links[0].first < s.scroll+m.docBodyHeight(s) {
		s.focus = 0
	}
}

// moveFocus is ↑↓ in a document: to the next link when it's in view, otherwise
// one line of scrolling, so the text between links can still be read.
func (m *tuiModel) moveFocus(dir int) {
	s := m.top()
	links, bh := s.doc(m.contentW(s)).links, m.docBodyHeight(s)
	next := -1
	if dir > 0 {
		for i, l := range links {
			if (s.focus < 0 && l.first >= s.scroll) || (s.focus >= 0 && i > s.focus) {
				next = i
				break
			}
		}
		if next >= 0 && links[next].first < s.scroll+bh {
			s.focus = next
			m.ensureVisible()
			return
		}
		s.scroll++
	} else {
		for i := len(links) - 1; i >= 0; i-- {
			if (s.focus < 0 && links[i].first < s.scroll+bh) || (s.focus >= 0 && i < s.focus) {
				next = i
				break
			}
		}
		if next >= 0 && links[next].first >= s.scroll {
			s.focus = next
			m.ensureVisible()
			return
		}
		s.scroll--
	}
	m.clampScroll()
	if s.focus >= 0 && s.focus < len(links) {
		if l := links[s.focus]; l.first < s.scroll || l.first >= s.scroll+bh {
			s.focus = -1
		}
	}
}

// focusLink is tab: the next link wherever it is, scrolled into view.
func (m *tuiModel) focusLink(step int) {
	s := m.top()
	links := s.doc(m.contentW(s)).links
	if len(links) == 0 {
		return
	}
	if s.focus < 0 {
		s.focus = len(links) - 1
		if step > 0 {
			for i, l := range links {
				if l.first >= s.scroll {
					s.focus = i
					break
				}
			}
		}
		step = 0
	}
	s.focus = (s.focus + step + len(links)) % len(links)
	m.ensureVisible()
}

// choose moves the selection; that project's block gets the bar and chip.
func (m *tuiModel) choose(i int) {
	if i < 0 || i >= len(m.doc.sections) || i == m.sel {
		return
	}
	m.sel = i
}

func digitKey(key string, n int) int {
	if len(key) == 1 && key[0] >= '1' && key[0] <= '9' {
		if d := int(key[0] - '1'); d < n {
			return d
		}
	}
	return -1
}

// handle applies one key. Anything that needs I/O becomes an intent.
func (m *tuiModel) handle(key string) {
	m.status = ""
	s := m.top()
	switch key {
	case "q", "\x03", "\x04":
		m.quit = true
		return
	case "m":
		m.intent = &tuiIntent{kind: "dm"}
		return
	case "p":
		m.paused = !m.paused
		return
	}
	switch s.kind {
	case "home":
		switch key {
		case "\x1b[A", "\x1bOA", "k", "\x1b[Z":
			m.choose(m.sel - 1)
		case "\x1b[B", "\x1bOB", "j", "\t":
			m.choose(m.sel + 1)
		case "\r", "\n", "\x1b[C", "\x1bOC", "l", " ":
			if len(m.doc.sections) > 0 {
				m.intent = &tuiIntent{kind: "section", index: m.sel}
			}
		default:
			if d := digitKey(key, len(m.doc.sections)); d >= 0 {
				m.choose(d)
				m.intent = &tuiIntent{kind: "section", index: d}
			}
		}
	case "doc":
		links := s.doc(m.contentW(s)).links
		bh := m.docBodyHeight(s)
		switch key {
		case "\x1b", "\x1b[D", "\x1bOD", "h", "\x7f", "\x08":
			m.pop()
			return
		case "\x1b[A", "\x1bOA", "k":
			m.moveFocus(-1)
		case "\x1b[B", "\x1bOB", "j":
			m.moveFocus(1)
		case " ", "\x1b[6~", "f":
			s.scroll += bh - 1
			s.focus = -1
		case "b", "\x1b[5~":
			s.scroll -= bh - 1
			s.focus = -1
		case "g", "\x1b[H":
			s.scroll, s.focus = 0, -1
		case "G", "\x1b[F":
			s.scroll, s.focus = m.maxScroll(), -1
		case "\t":
			m.focusLink(1)
		case "\x1b[Z":
			m.focusLink(-1)
		case "\r", "\n", "\x1b[C", "\x1bOC", "l":
			if s.focus >= 0 && s.focus < len(links) {
				m.intent = &tuiIntent{kind: "open", target: links[s.focus]}
			} else if len(links) > 0 {
				m.focusLink(1)
			}
		case "y":
			if s.focus >= 0 && s.focus < len(links) {
				m.intent = &tuiIntent{kind: "copy", text: infoCopyText(links[s.focus])}
			}
		default:
			if d := digitKey(key, len(m.doc.sections)); d >= 0 && s.entry > 0 {
				m.choose(d)
				m.intent = &tuiIntent{kind: "section", index: d, replace: true}
			}
		}
	case "image":
		switch key {
		case "\x1b", "\x1b[D", "h", "\x7f", "\r":
			m.pop()
		}
	case "info":
		switch key {
		case "\x1b", "\x1b[D", "h", "\x7f":
			m.pop()
		case "y", "\r":
			m.intent = &tuiIntent{kind: "copy", text: infoCopyText(s.info)}
		}
	}
	m.clampScroll()
}

func infoCopyText(l docLink) string {
	if l.kind == linkFile {
		return "curl -LO " + l.url
	}
	return l.url
}

// ── frames ───────────────────────────────────────────────────────────────

func band(text string, colour, width int) string {
	return bg(colour) + fg(colWhite) + sgrBold + padTo(" "+clip(text, width-2), width) + sgrReset
}

func ornament(width int) string {
	pattern := []rune(tuiText.Ornament)
	if width < len(pattern) {
		pattern = pattern[:width]
	}
	return fg(colOrnament) + string(pattern) + sgrReset
}

func (m *tuiModel) footer(keys, position string) []string {
	inner := m.inner()
	if m.status != "" {
		keys = m.status
	}
	text := clip(keys, inner-utf8.RuneCountInString(position)-1)
	gap := inner - utf8.RuneCountInString(text) - utf8.RuneCountInString(position)
	if gap < 1 {
		gap = 1
	}
	return []string{
		" " + fg(colMuted) + strings.Repeat("─", inner) + sgrReset,
		" " + text + strings.Repeat(" ", gap) + position,
	}
}

// frame draws the whole screen: every line at most m.w wide, at most m.h lines.
func (m *tuiModel) frame() []string {
	switch m.top().kind {
	case "doc":
		return m.docFrame()
	case "image":
		return m.imageFrame()
	case "info":
		return m.infoFrame()
	}
	return m.homeFrame()
}

func (m *tuiModel) fill(lines, footer []string) []string {
	h := m.height()
	for len(lines) < h-len(footer) {
		lines = append(lines, "")
	}
	lines = lines[:h-len(footer)]
	return append(lines, footer...)
}

func sectionImage(sec gemSection) string {
	for _, b := range sec.blocks {
		if b.kind == "link" && isImageURL(b.url) && ownURL(b.url) {
			return b.url
		}
	}
	return ""
}

func sectionBlurb(blocks []gemBlock) string {
	for _, b := range blocks {
		if b.kind == "text" {
			return b.text
		}
	}
	return ""
}

func (m *tuiModel) siteBand() string {
	return band(strings.TrimSpace(tuiText.Band)+"  ·  "+m.doc.title, colCobalt, m.width())
}

// block lays out rows the way the list does: a bar beside the chosen entry's
// first barRows rows, the marks' column, two spaces, then the text.
func (m *tuiModel) block(chosen bool, colour int, left, right []string, rows, barRows int) []string {
	markW := m.markW()
	out := make([]string, rows)
	for r := range out {
		bar := " "
		if chosen && r < barRows {
			bar = fg(colour) + "▌" + sgrReset
		}
		l, rt := "", ""
		if r < len(left) && markW > 0 {
			l = fg(colour) + left[r] + sgrReset
		}
		if r < len(right) {
			rt = right[r]
		}
		gap := ""
		if markW > 0 {
			gap = "  "
		}
		out[r] = bar + " " + padTo(l, markW) + gap + rt
	}
	return out
}

// entryLabel is how a project reads in the list and on its own chip.
func entryLabel(i int, heading string) string { return fmt.Sprintf(" %d  %s", i+1, heading) }

func (m *tuiModel) keysWithRange(keys string) string {
	return strings.ReplaceAll(keys, "{n}", fmt.Sprintf("1–%d", len(m.doc.sections)))
}

// homeFrame is a contents page: every project a block, its mark beside its
// name and summary. The chosen one has a bar and a chip.
func (m *tuiModel) homeFrame() []string {
	mk, h := m.theMarks(), m.blockRows()
	textW := m.contentW(m.top())
	var body []string
	var tops []int
	selTop, selEnd := 0, 0
	for i, sec := range m.doc.sections {
		num := fmt.Sprint(i + 1)
		var right []string
		if i == m.sel {
			right = append(right, chip(num+"  "+clip(shortName(sec.heading), textW-6), accentFor(i)))
		} else {
			right = append(right, tag(num, accentFor(i))+"  "+sgrBold+clip(shortName(sec.heading), textW-4)+sgrReset)
		}
		blurb := wrapWords(sectionBlurb(sec.blocks), textW, "", "")
		if len(blurb) > h-1 {
			blurb = blurb[:h-1]
			blurb[h-2] = clip(blurb[h-2]+" …", textW)
		}
		right = append(right, blurb...)
		tops = append(tops, len(body))
		if i == m.sel {
			selTop = len(body)
		}
		body = append(body, m.block(i == m.sel, accentFor(i), mk.lines(i), right, h, h)...)
		if i == m.sel {
			selEnd = len(body)
		}
		body = append(body, "")
	}
	room := m.height() - 4
	// Start at the earliest entry that still keeps the chosen one in view.
	start := selTop
	for _, t := range tops {
		if t <= selTop && selEnd-t <= room {
			start = t
			break
		}
	}
	lines := []string{m.siteBand(), ""}
	for i := start; i < len(body) && i < start+room; i++ {
		lines = append(lines, body[i])
	}
	return m.fill(lines, m.footer(m.keysWithRange(tuiText.HomeKeys), ""))
}

// header is the top of a screen past the list: the band, then the screen's
// chip, in the same colour as its row in the list.
func (m *tuiModel) header(s *screen) []string {
	return []string{m.siteBand(), " " + chip(m.chipTitle(s), s.accent), ""}
}

func (m *tuiModel) chipTitle(s *screen) string {
	if s.entry > 0 {
		return fmt.Sprintf("%d  %s", s.entry, s.title)
	}
	return s.title
}

// shownURL is a link's address as the footer shows it.
func shownURL(l docLink) string {
	if strings.HasPrefix(l.url, geminiHost) {
		return strings.TrimPrefix(l.url, geminiHost)
	}
	return strings.TrimPrefix(l.url, "https://")
}

func (m *tuiModel) docFrame() []string {
	s := m.top()
	cw := m.contentW(s)
	r := s.doc(cw)
	content := []string{chip(clip(m.chipTitle(s), cw-2), s.accent)}
	if !s.rink {
		content = append(content, "")
	}
	end := s.scroll + m.docBodyHeight(s)
	if end > len(r.lines) {
		end = len(r.lines)
	}
	focusFirst, focusN := -1, 0
	if s.focus >= 0 && s.focus < len(r.links) {
		focusFirst, focusN = r.links[s.focus].first, len(r.links[s.focus].plain)
	}
	for i := s.scroll; i < end; i++ {
		line := r.lines[i]
		if i >= focusFirst && i < focusFirst+focusN {
			line = chipRow(r.links[s.focus].plain[i-focusFirst], s.accent, cw)
		}
		content = append(content, line)
	}
	lines := []string{m.siteBand()}
	if s.rink {
		// A project's page is its block from the list, opened: the same bar,
		// its mark in the same column, the text beside it.
		lines = append(lines, "")
		lines = append(lines, m.block(true, s.accent, m.theMarks().lines(s.entry-1), content, m.height()-4, m.blockRows())...)
	} else {
		for _, l := range content {
			lines = append(lines, " "+l)
		}
	}
	keys := tuiText.DocKeys
	if s.entry > 0 {
		keys = m.keysWithRange(tuiText.EntryKeys)
	}
	if s.focus >= 0 && s.focus < len(r.links) {
		l := r.links[s.focus]
		action := tuiText.OpenHere
		if l.kind == linkWeb || l.kind == linkFile {
			action = tuiText.OpenWeb
		}
		keys = linkMarks[l.kind] + " " + shownURL(l) + " · " + action
	}
	position := ""
	if max := m.maxScroll(); max > 0 {
		position = fmt.Sprintf("%d%%", s.scroll*100/max)
	}
	return m.fill(lines, m.footer(keys, position))
}

func (m *tuiModel) imageFrame() []string {
	s := m.top()
	lines := m.header(s)
	if img := cachedImage(s.imgURL); img != nil {
		art := drawImage(s.imgURL, img, m.inner(), m.bodyHeight()-2)
		left := 0
		if len(art) > 0 {
			left = (m.inner() - visibleWidth(art[0])) / 2
		}
		for _, l := range art {
			lines = append(lines, " "+strings.Repeat(" ", left)+l)
		}
	} else {
		lines = append(lines, " "+clip(tuiText.NoImage, m.inner()))
	}
	lines = append(lines, " "+sgrItalic+clip(s.caption, m.inner())+sgrReset)
	return m.fill(lines, m.footer(tuiText.ImageKeys, ""))
}

func (m *tuiModel) infoFrame() []string {
	s := m.top()
	inner := m.inner()
	l := s.info
	lines := m.header(s)
	for _, t := range wrapWords(l.label, inner, "", "") {
		lines = append(lines, " "+sgrBold+t+sgrReset)
	}
	lines = append(lines, "")
	body := tuiText.WebBody
	if l.kind == linkFile {
		body = tuiText.FileBody
	}
	for _, t := range wrapWords(body, inner, "", "") {
		lines = append(lines, " "+t)
	}
	lines = append(lines, "")
	for _, piece := range hardWrap(l.url, inner) {
		lines = append(lines, " "+fg(s.accent)+sgrUnder+link(l.url, piece)+sgrReset)
	}
	if l.kind == linkFile {
		lines = append(lines, "")
		for _, piece := range hardWrap("curl -LO "+l.url, inner-2) {
			lines = append(lines, " "+bg(colCode)+fg(colGold)+padTo(" "+piece, inner)+sgrReset)
		}
	}
	return m.fill(lines, m.footer(tuiText.InfoKeys, ""))
}

// ── the session ──────────────────────────────────────────────────────────

const (
	tuiIdleLimit  = 20 * time.Minute
	tuiStillAfter = 3 * time.Minute // the marks rest once nobody has pressed a key for this long
	tuiFPS        = 6
)

// screenWriter sends only the lines that changed since the last frame, so the
// marks can drift without redrawing the whole screen.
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

// animating: marks are on screen, motion isn't paused, and someone has been
// here lately.
func (m *tuiModel) animating(lastKey time.Time) bool {
	s := m.top()
	return !m.paused && (s.kind == "home" || s.rink) && m.theMarks() != nil && time.Since(lastKey) < tuiStillAfter
}

func runPortfolioTUI(s ssh.Session, c *Content, v Visitor, keys <-chan string) {
	pty, winCh, _ := s.Pty()
	m := newTUIModel(c.Portfolio("portfolio"), c.Portfolio("portfolio-nus"), pty.Window.Width, pty.Window.Height)
	m.seed = time.Now().UnixNano()
	fmt.Fprint(s, "\x1b[?1049h\x1b[?25l\x1b[2J")
	defer fmt.Fprint(s, "\x1b[?25h\x1b[?1049l"+tuiText.Bye+"\r\n")

	var mu sync.Mutex // guards m and sw between the key loop and loading redraws
	sw := &screenWriter{w: s}
	draw := func() {
		mu.Lock()
		defer mu.Unlock()
		sw.draw(m.frame())
	}

	// Fetch the pictures ahead, so opening one is instant.
	go func() {
		for _, sec := range m.doc.sections {
			if u := sectionImage(sec); u != "" {
				fetchImage(u)
			}
		}
	}()
	draw()

	idle := time.NewTimer(tuiIdleLimit)
	defer idle.Stop()
	tick := time.NewTicker(time.Second / tuiFPS)
	defer tick.Stop()
	lastKey, lastTick := time.Now(), time.Now()
	for {
		select {
		case key, ok := <-keys:
			if !ok {
				return
			}
			idle.Reset(tuiIdleLimit)
			lastKey = time.Now()
			mu.Lock()
			m.handle(key)
			quit, intent := m.quit, m.intent
			m.intent = nil
			mu.Unlock()
			if quit {
				return
			}
			if intent != nil {
				m.perform(intent, s, c, v, keys, draw, &mu)
				if intent.kind == "dm" || intent.kind == "open" && intent.target.kind == linkPlay {
					mu.Lock()
					sw.reset()
					mu.Unlock()
				}
			}
			draw()
		case now := <-tick.C:
			dt := now.Sub(lastTick).Seconds()
			lastTick = now
			mu.Lock()
			moving := m.animating(lastKey)
			if moving {
				m.theMarks().step(math.Min(dt, 0.25))
			}
			mu.Unlock()
			if moving {
				draw()
			}
		case win, ok := <-winCh:
			if !ok {
				winCh = nil
				continue
			}
			mu.Lock()
			m.w, m.h = win.Width, win.Height
			for _, sc := range m.stack {
				sc.cacheW = 0
			}
			m.handle("")
			sw.reset()
			mu.Unlock()
			draw()
		case <-idle.C:
			return
		}
	}
}

// perform does what an intent needs: fetching, running a live piece, copying.
func (m *tuiModel) perform(in *tuiIntent, s ssh.Session, c *Content, v Visitor, keys <-chan string, draw func(), mu *sync.Mutex) {
	set := func(f func()) {
		mu.Lock()
		f()
		mu.Unlock()
	}
	loading := func() {
		set(func() { m.status = tuiText.Loading })
		draw()
		set(func() { m.status = "" })
	}
	accent := m.top().accent
	switch in.kind {
	case "section":
		sec := m.doc.sections[in.index]
		blocks := append([]gemBlock{}, sec.blocks...)
		if strings.HasPrefix(sec.heading, "live surfaces") {
			loading()
			blocks = append(blocks, gemBlock{kind: "blank"}, gemBlock{kind: "head", text: tuiText.RightNow}, gemBlock{kind: "text", text: liveSummary(c)})
		}
		set(func() {
			if in.replace && m.top().entry > 0 {
				m.pop()
			}
			m.push(&screen{kind: "doc", title: sec.heading, accent: accentFor(in.index), blocks: blocks, entry: in.index + 1, rink: true})
		})
	case "copy":
		fmt.Fprint(s, "\x1b]52;c;"+base64.StdEncoding.EncodeToString([]byte(in.text))+"\x07")
		set(func() { m.status = tuiText.Copied })
	case "dm":
		m.runInput(s, keys, mu, "write to seb. only seb reads it.", func(t string) string { return c.SendDM(v, t) })
	case "open":
		l := in.target
		switch l.kind {
		case linkImage:
			loading()
			if _, err := fetchImage(l.target); err != nil {
				set(func() {
					m.push(&screen{kind: "info", title: tuiText.WebTitle, accent: accent, info: docLink{label: l.label, url: l.url, kind: linkWeb}})
					m.status = tuiText.NoImage
				})
				return
			}
			set(func() {
				m.push(&screen{kind: "image", title: l.label, accent: accent, imgURL: l.target, caption: l.label})
			})
		case linkPlay:
			switch l.target {
			case "string":
				fmt.Fprint(s, "\x1b[2J\x1b[H")
				playString(s, c, v, keys)
				fmt.Fprint(s, "\x1b[2J")
			case "dm":
				m.runInput(s, keys, mu, "write to seb. only seb reads it.", func(t string) string { return c.SendDM(v, t) })
			case "post":
				m.runInput(s, keys, mu, "a line for the board. seb approves it first; then it fades over ten days.", func(t string) string { return c.PostBoard(v, t) })
			case "sign":
				m.runInput(s, keys, mu, "one line for the guestbook.", func(t string) string { return c.SignGuestbook(v, "terminal visitor", t) })
			}
		case linkHere:
			loading()
			var blocks []gemBlock
			title := l.label
			switch {
			case l.target == "board":
				blocks = plainBlocks(c.RenderBoard())
			case l.target == "room":
				blocks = plainBlocks(c.renderRoom())
			case l.target == "feed":
				blocks = plainBlocks(c.renderFeed())
			case l.target == "mail":
				blocks = plainBlocks(c.RenderMail(v))
			case l.target == "case":
				blocks, title = flatten(m.caseDoc), "nus · case study"
			case strings.HasPrefix(l.target, "page:"):
				blocks = plainBlocks(c.RenderPage(strings.TrimPrefix(l.target, "page:")))
			case strings.HasSuffix(strings.ToLower(l.target), ".gmi"):
				if text, err := fetchSiteText(l.target); err == nil {
					d := parseGemDoc(text)
					if d.title != "" {
						title, d.title = d.title, "" // the band carries the title
					}
					blocks = flatten(d)
				}
			default:
				if text, err := fetchSiteText(l.target); err == nil {
					blocks = plainBlocks(text)
				}
			}
			if len(blocks) == 0 {
				set(func() { m.status = tuiText.Unreachable })
				return
			}
			set(func() { m.push(&screen{kind: "doc", title: title, accent: accent, blocks: blocks}) })
		case linkDownloads:
			loading()
			blocks, err := downloadBlocks()
			set(func() {
				if err != nil {
					m.push(&screen{kind: "info", title: tuiText.WebTitle, accent: accent, info: docLink{label: l.label, url: l.url, kind: linkWeb}})
					return
				}
				m.push(&screen{kind: "doc", title: tuiText.Downloads, accent: accent, blocks: blocks})
			})
		case linkFile:
			set(func() { m.push(&screen{kind: "info", title: tuiText.FileTitle, accent: accent, info: l}) })
		default:
			set(func() { m.push(&screen{kind: "info", title: tuiText.WebTitle, accent: accent, info: l}) })
		}
	}
}

// runInput takes the screen for writing, then reports the result in the footer.
func (m *tuiModel) runInput(s ssh.Session, keys <-chan string, mu *sync.Mutex, prompt string, send func(string) string) {
	fmt.Fprint(s, "\x1b[2J\x1b[H\x1b[?25h")
	text := readMessage(s, crlfWriter{s}, keys, prompt)
	result := "nothing sent."
	if strings.TrimSpace(text) != "" {
		result = strings.TrimSpace(send(text))
	}
	fmt.Fprint(s, "\x1b[?25l\x1b[2J")
	mu.Lock()
	m.status = strings.ReplaceAll(result, "\n", " ")
	mu.Unlock()
}

var siteTextClient = &http.Client{Timeout: 8 * time.Second}

// fetchSiteText reads a text page from cbassuarez.com (a .gmi, or /cli/...).
func fetchSiteText(raw string) (string, error) {
	if !ownURL(raw) {
		return "", fmt.Errorf("not on cbassuarez.com")
	}
	req, err := http.NewRequest("GET", raw, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/gemini, text/plain")
	resp, err := siteTextClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return string(body), err
}

// liveSummary is what's happening right now, for the live surfaces entry.
func liveSummary(c *Content) string {
	room := strings.TrimSpace(strings.SplitN(c.renderRoom(), "\n", 2)[0])
	posts := strings.Count(c.RenderBoard(), "\n  20") // one dated line per post
	return fmt.Sprintf("%s The board has %d line%s up.", room, posts, plural(posts))
}

// ── nus downloads, per platform ──────────────────────────────────────────

type releaseAsset struct {
	Name string `json:"name"`
	Size int64  `json:"size"`
	URL  string `json:"browser_download_url"`
}

type release struct {
	Tag       string         `json:"tag_name"`
	Published string         `json:"published_at"`
	HTMLURL   string         `json:"html_url"`
	Assets    []releaseAsset `json:"assets"`
}

var releaseCache = struct {
	sync.Mutex
	at  time.Time
	rel *release
}{}

func latestNusRelease() (*release, error) {
	releaseCache.Lock()
	defer releaseCache.Unlock()
	if releaseCache.rel != nil && time.Since(releaseCache.at) < 10*time.Minute {
		return releaseCache.rel, nil
	}
	// /releases/latest skips pre-releases, and every nus release is a preview.
	req, _ := http.NewRequest("GET", "https://api.github.com/repos/cbassuarez/nus/releases?per_page=1", nil)
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := siteTextClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var rels []release
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&rels) != nil || len(rels) == 0 {
		return nil, fmt.Errorf("no release")
	}
	releaseCache.rel, releaseCache.at = &rels[0], time.Now()
	return releaseCache.rel, nil
}

func downloadBlocks() ([]gemBlock, error) {
	rel, err := latestNusRelease()
	if err != nil {
		return nil, err
	}
	blocks := []gemBlock{{kind: "text", text: fmt.Sprintf("nus %s, released %s. Preview builds: pick yours, and it downloads in your own terminal.", rel.Tag, day(rel.Published))}}
	var sums string
	for _, a := range rel.Assets {
		if a.Name == "SHA256SUMS.txt" {
			sums = a.URL
		}
	}
	groups := []struct{ name, match string }{{"macOS", "macos"}, {"Windows", "windows"}, {"Linux", "linux"}, {"Linux (Debian, Ubuntu)", ".deb"}}
	for _, g := range groups {
		var found []releaseAsset
		for _, a := range rel.Assets {
			name := strings.ToLower(a.Name)
			if strings.Contains(name, g.match) && (g.match != "linux" || !strings.HasSuffix(name, ".deb")) {
				found = append(found, a)
			}
		}
		if len(found) == 0 {
			continue
		}
		blocks = append(blocks, gemBlock{kind: "blank"}, gemBlock{kind: "sub", text: g.name})
		for _, a := range found {
			blocks = append(blocks, gemBlock{kind: "link", text: fmt.Sprintf("%s · %d MB", a.Name, (a.Size+(1<<19))>>20), url: a.URL})
		}
	}
	if sums != "" {
		blocks = append(blocks, gemBlock{kind: "blank"}, gemBlock{kind: "text", text: tuiText.VerifyHint},
			gemBlock{kind: "pre", text: "curl -LO " + sums},
			gemBlock{kind: "pre", text: "shasum -a 256 -c SHA256SUMS.txt --ignore-missing"})
	}
	if rel.HTMLURL != "" {
		blocks = append(blocks, gemBlock{kind: "blank"}, gemBlock{kind: "link", text: "this release on GitHub", url: rel.HTMLURL})
	}
	return blocks, nil
}
