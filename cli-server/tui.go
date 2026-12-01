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
	colCobalt = 25  // Blueprint
	colWhite  = 231 // text on colour
	colGold   = 178 // the ornament, commands
	colMuted  = 244 // URLs, rules, keys
	colCode   = 236 // command background
)

// red, blue, gold, green, violet, teal: one per project, in order.
var signalColors = []int{167, 33, 178, 71, 98, 37}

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

var linkMarks = map[linkKind]string{linkWeb: "↗", linkHere: "→", linkPlay: "▶", linkImage: "▣", linkFile: "↓", linkDownloads: "↓"}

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
				add(sgrBold + fg(accent) + l + sgrReset)
			}
		case "head":
			add(sgrBold + fg(accent) + strings.ToUpper(clip(b.text, width)) + sgrReset)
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
			add(fg(colGold) + clip(b.text, width) + sgrReset)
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
			// Links that leave the terminal show where they go.
			if kind == linkWeb || kind == linkFile {
				for _, piece := range hardWrap(b.url, width-2) {
					add("  " + fg(colMuted) + link(b.url, piece) + sgrReset)
				}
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
	focus   int // focused link in a doc, -1 for none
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
	kind   string // section, open, copy, dm
	index  int
	target docLink
	text   string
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
}

func newTUIModel(portfolio, caseStudy string, w, h int) *tuiModel {
	return &tuiModel{
		doc:     parseGemDoc(portfolio),
		caseDoc: parseGemDoc(caseStudy),
		stack:   []*screen{{kind: "home", accent: colCobalt, focus: -1}},
		w:       w,
		h:       h,
	}
}

func (m *tuiModel) top() *screen { return m.stack[len(m.stack)-1] }

func (m *tuiModel) push(s *screen) {
	s.focus = -1
	m.stack = append(m.stack, s)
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

func (m *tuiModel) inner() int      { return m.width() - 2 }
func (m *tuiModel) bodyHeight() int { return m.height() - 3 }

func accentFor(i int) int { return signalColors[i%len(signalColors)] }

func (m *tuiModel) maxScroll() int {
	s := m.top()
	if s.kind != "doc" {
		return 0
	}
	if n := len(s.doc(m.inner()).lines) - m.bodyHeight(); n > 0 {
		return n
	}
	return 0
}

// focusLink moves the focus by step and scrolls it into view.
func (m *tuiModel) focusLink(step int) {
	s := m.top()
	links := s.doc(m.inner()).links
	if len(links) == 0 {
		return
	}
	if s.focus < 0 {
		// Start from the first link in view (or the last, going backwards).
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
	l := links[s.focus]
	if l.first < s.scroll || l.first >= s.scroll+m.bodyHeight() {
		s.scroll = l.first - m.bodyHeight()/3
	}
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
	}
	switch s.kind {
	case "home":
		switch key {
		case "\x1b[A", "\x1bOA", "k", "\x1b[Z":
			if m.sel > 0 {
				m.sel--
			}
		case "\x1b[B", "\x1bOB", "j", "\t":
			if m.sel < len(m.doc.sections)-1 {
				m.sel++
			}
		case "\r", "\n", "\x1b[C", "\x1bOC", "l", " ":
			if len(m.doc.sections) > 0 {
				m.intent = &tuiIntent{kind: "section", index: m.sel}
			}
		default:
			if len(key) == 1 && key[0] >= '1' && key[0] <= '9' {
				if n := int(key[0] - '1'); n < len(m.doc.sections) {
					m.sel = n
					m.intent = &tuiIntent{kind: "section", index: n}
				}
			}
		}
	case "doc":
		links := s.doc(m.inner()).links
		switch key {
		case "\x1b", "\x1b[D", "\x1bOD", "h", "\x7f", "\x08":
			m.pop()
			return
		case "\x1b[A", "\x1bOA", "k":
			s.scroll--
		case "\x1b[B", "\x1bOB", "j":
			s.scroll++
		case " ", "\x1b[6~", "f":
			s.scroll += m.bodyHeight() - 1
		case "b", "\x1b[5~":
			s.scroll -= m.bodyHeight() - 1
		case "g", "\x1b[H":
			s.scroll = 0
		case "G", "\x1b[F":
			s.scroll = m.maxScroll()
		case "\t":
			m.focusLink(1)
		case "\x1b[Z":
			m.focusLink(-1)
		case "\r", "\n":
			if s.focus >= 0 && s.focus < len(links) {
				m.intent = &tuiIntent{kind: "open", target: links[s.focus]}
			} else if len(links) > 0 {
				m.focusLink(1)
			}
		case "y":
			if s.focus >= 0 && s.focus < len(links) {
				m.intent = &tuiIntent{kind: "copy", text: infoCopyText(links[s.focus])}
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
	if s := m.top(); s.kind == "doc" {
		if max := m.maxScroll(); s.scroll > max {
			s.scroll = max
		}
		if s.scroll < 0 {
			s.scroll = 0
		}
	}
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
	return fg(colGold) + string(pattern) + sgrReset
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
		" " + fg(colMuted) + text + strings.Repeat(" ", gap) + position + sgrReset,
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

func (m *tuiModel) homeFrame() []string {
	w, inner := m.width(), m.inner()
	lines := []string{band(strings.TrimSpace(tuiText.Band)+"  ·  "+m.doc.title, colCobalt, w), ""}
	lines = append(lines, " "+sgrBold+clip(tuiText.Greeting, inner)+sgrReset, " "+ornament(inner))

	intro := wrapWords(sectionBlurb(m.doc.intro), inner, "", "")
	room := m.height() - len(lines) - 3 - len(m.doc.sections) - 2
	if room > 3 {
		room = 3
	}
	if room < 0 {
		room = 0
	}
	if len(intro) > room {
		intro = intro[:room]
	}
	for _, l := range intro {
		lines = append(lines, " "+l)
	}
	lines = append(lines, "")

	wide := m.width() >= 100
	listW := inner
	if wide {
		listW = 40
	}
	var list []string
	for i, sec := range m.doc.sections {
		num := fmt.Sprintf("%d", i+1)
		label := clip(sec.heading, listW-5)
		if i == m.sel {
			list = append(list, bg(accentFor(i))+fg(colWhite)+sgrBold+padTo(" "+num+"  "+label, listW)+sgrReset)
		} else {
			list = append(list, " "+fg(accentFor(i))+sgrBold+num+sgrReset+"  "+label)
		}
	}

	var sec gemSection
	if m.sel < len(m.doc.sections) {
		sec = m.doc.sections[m.sel]
	}
	rows := m.height() - len(lines) - 2
	if wide {
		previewW := inner - listW - 3
		preview := []string{sgrBold + fg(accentFor(m.sel)) + clip(sec.heading, previewW) + sgrReset}
		if u := sectionImage(sec); u != "" {
			if img := cachedImage(u); img != nil {
				maxRows := rows - 6
				if maxRows > 14 {
					maxRows = 14
				}
				preview = append(preview, drawImage(u, img, previewW, maxRows)...)
			} else {
				preview = append(preview, fg(colMuted)+tuiText.Loading+sgrReset)
			}
		}
		preview = append(preview, wrapWords(sectionBlurb(sec.blocks), previewW, "", "")...)
		preview = append(preview, "", fg(accentFor(m.sel))+"enter →"+sgrReset)
		for i := 0; i < rows; i++ {
			left, right := "", ""
			if i < len(list) {
				left = list[i]
			}
			if i < len(preview) {
				right = preview[i]
			}
			lines = append(lines, " "+padTo(left, listW)+" "+fg(colMuted)+"│"+sgrReset+" "+right)
		}
	} else {
		for _, l := range list {
			lines = append(lines, " "+l)
		}
		if blurb := sectionBlurb(sec.blocks); blurb != "" {
			lines = append(lines, "")
			for _, l := range wrapWords(blurb, inner, "", "") {
				lines = append(lines, " "+fg(colMuted)+l+sgrReset)
			}
		}
	}
	return m.fill(lines, m.footer(tuiText.HomeKeys, ""))
}

func (m *tuiModel) docFrame() []string {
	s := m.top()
	inner := m.inner()
	r := s.doc(inner)
	lines := []string{band(s.title, s.accent, m.width())}
	end := s.scroll + m.bodyHeight()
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
			line = bg(s.accent) + fg(colWhite) + sgrBold + clip(r.links[s.focus].plain[i-focusFirst], inner) + sgrReset
		}
		lines = append(lines, " "+line)
	}
	keys := tuiText.DocKeys
	if s.focus >= 0 && s.focus < len(r.links) {
		l := r.links[s.focus]
		if l.kind == linkWeb || l.kind == linkFile {
			keys = linkMarks[l.kind] + " " + tuiText.OpenWeb
		} else {
			keys = linkMarks[l.kind] + " " + tuiText.OpenHere + " · tab next · esc back"
		}
	}
	position := ""
	if max := m.maxScroll(); max > 0 {
		position = fmt.Sprintf("%d%%", s.scroll*100/max)
	}
	return m.fill(lines, m.footer(keys, position))
}

func (m *tuiModel) imageFrame() []string {
	s := m.top()
	lines := []string{band(s.title, s.accent, m.width())}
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
	lines = append(lines, " "+fg(colMuted)+sgrItalic+clip(s.caption, m.inner())+sgrReset)
	return m.fill(lines, m.footer(tuiText.ImageKeys, ""))
}

func (m *tuiModel) infoFrame() []string {
	s := m.top()
	inner := m.inner()
	l := s.info
	lines := []string{band(s.title, s.accent, m.width()), ""}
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

const tuiIdleLimit = 20 * time.Minute

func drawFrame(w io.Writer, lines []string) {
	fmt.Fprint(w, "\x1b[H"+strings.Join(lines, "\x1b[K\r\n")+"\x1b[K\x1b[J")
}

func runPortfolioTUI(s ssh.Session, c *Content, v Visitor, keys <-chan string) {
	pty, winCh, _ := s.Pty()
	m := newTUIModel(c.Portfolio("portfolio"), c.Portfolio("portfolio-nus"), pty.Window.Width, pty.Window.Height)
	fmt.Fprint(s, "\x1b[?1049h\x1b[?25l\x1b[2J")
	defer fmt.Fprint(s, "\x1b[?25h\x1b[?1049l"+tuiText.Bye+"\r\n")

	var mu sync.Mutex // guards m between the key loop and background redraws
	draw := func() {
		mu.Lock()
		defer mu.Unlock()
		drawFrame(s, m.frame())
	}

	// Fetch each project's picture in the background; redraw as they land.
	redraw := make(chan struct{}, 1)
	go func() {
		for _, sec := range m.doc.sections {
			if u := sectionImage(sec); u != "" {
				if _, err := fetchImage(u); err == nil {
					select {
					case redraw <- struct{}{}:
					default:
					}
				}
			}
		}
	}()
	draw()

	idle := time.NewTimer(tuiIdleLimit)
	defer idle.Stop()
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
				m.perform(intent, s, c, v, keys, draw, &mu)
			}
			draw()
		case <-redraw:
			draw()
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
			mu.Unlock()
			fmt.Fprint(s, "\x1b[2J")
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
		set(func() { m.push(&screen{kind: "doc", title: sec.heading, accent: accentFor(in.index), blocks: blocks}) })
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
