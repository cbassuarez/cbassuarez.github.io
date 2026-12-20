package main

// Screens and keys. The contents page lists every project as a block; every
// screen past it is laid out as that block opened: the band, a coloured bar,
// the project's mark in the left column, and beside it a chip with the
// screen's title, then its menu or text. Anything that needs the network runs
// in the background behind a loading screen, so keys never pile up.

import (
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"
)

// listItem is one row of a menu.
type listItem struct {
	key     string // the marker in the row's tag: ▶ → ↓ ↗ §, or a number
	label   string
	note    string // right-aligned: a size, a date
	detail  string // shown under the row while it's chosen
	link    *docLink
	value   func() string // a setting's current value, shown after its label
	adjust  func(dir int) // ←→ change a setting
	explain func() string // the description, when it depends on the value
	enter   func(m *tuiModel)
}

type screen struct {
	kind      string // home, list, doc, image, info, loading, play, prompt
	title     string
	accent    int
	proj      int  // 1-based project whose mark stays beside this screen; 0 for none
	portfolio bool // belongs to the nested project browser
	blog      bool // blog index or a descendant, including visits from the welcome letter
	page      bool // a project's own page
	// list
	head  []gemBlock // above the rows
	note  []string   // filled in later (live surfaces: what's happening now)
	items []listItem
	tail  []gemBlock // below the rows
	sel   int
	// doc
	blocks      []gemBlock
	scroll      int
	focus       int // focused link in a doc, -1 for none
	cacheW      int
	printHeight int
	cache       rendered
	// image, info
	imgURL, caption string
	info            docLink
	// loading
	token int
	// a tool's own state (dmosh, the VPP runtime)
	tool any
	// when it appeared: an enter in the first instant is a double-press, not a choice
	shownAt time.Time
}

func (s *screen) doc(width int) rendered {
	if s.cacheW != width {
		s.cache, s.cacheW = renderDocWithPrints(s.blocks, width, s.accent, s.printHeight), width
	}
	return s.cache
}

type tuiIntent struct {
	kind string // copy, dm, string, post, sign
	text string
}

type tuiModel struct {
	doc               gemDoc
	caseDoc           gemDoc
	stack             []*screen
	sel               int
	w, h              int
	quit              bool
	intent            *tuiIntent
	status            string
	marks             *marks
	marksW            int
	token             int
	later             chan func() // background results, applied in the key loop
	done              chan struct{}
	c                 *Content
	v                 Visitor
	clock             func() time.Time // set in a session; nil in tests
	letterMode        bool
	blogMode          bool // direct blog login
	nativePlate       *blogPlate
	nativePos         terminalImagePlacement
	graphicsSupported bool
	draft             []rune
	composer          *letterComposer
	railFocus         bool
	railSel           int
	portfolioVisit    []*screen
	tenneyRoom        *tenneySoundRoom
	walkRoom          *tenneySoundRoom
	walkPlayer        io.Writer // opt-in local player consumes pairing events on SSH stderr
	walkOpeningUntil  time.Time
	lastWalk          string
	browserOpener     bool // opt-in local launcher consumes browser requests on SSH stderr
}

// doublePress is how soon after a page appears an enter is taken to be the
// second half of the press that opened it, and ignored.
const doublePress = 350 * time.Millisecond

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
	if m.top().blog {
		s.blog = true
	}
	if p, ok := s.tool.(portfolioPayload); ok {
		m.doc = p.doc
		m.caseDoc = p.caseDoc
		m.marks = nil
		m.marksW = 0
		s.tool = nil
	}
	s.focus = -1
	if m.clock != nil {
		s.shownAt = m.clock()
	}
	m.stack = append(m.stack, s)
	if s.kind == "doc" {
		if s.blog {
			s.printHeight = min(24, m.docBodyHeight(s)-2)
		}
		m.autoFocus()
	}
}

func (m *tuiModel) pop() {
	if len(m.stack) > 1 {
		m.stack = m.stack[:len(m.stack)-1]
	}
}

// ── geometry ─────────────────────────────────────────────────────────────

func (m *tuiModel) width() int {
	if m.w < 24 {
		return 24
	}
	return m.w - m.railWidth()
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
		m.marks, m.marksW = newMarks(m.doc.sections, m.width()), m.width()
	}
	return m.marks
}

func (m *tuiModel) markW() int {
	if mk := m.theMarks(); mk != nil {
		return mk.colW
	}
	return 0
}

// blockRows is how tall each entry is in the contents: its mark's height, at least 3.
func (m *tuiModel) blockRows() int {
	if mk := m.theMarks(); mk != nil && mk.rows > 3 {
		return mk.rows
	}
	return 3
}

// contentW is the width of the text beside the bar and the marks' column.
func (m *tuiModel) contentW() int {
	if m.top().blog {
		return m.screenTextWidth(m.top())
	}
	if m.welcomeScreen(m.top()) && m.top().kind == "doc" {
		return m.letterTextWidth()
	}
	if w := m.markW(); w > 0 {
		return m.inner() - w - 4
	}
	return m.inner() - 2
}

// bodyRows is the height between the band (and the blank line under it) and the footer.
func (m *tuiModel) bodyRows() int { return m.height() - 4 }

// docBodyHeight is a document's text height: the body less its title chip.
func (m *tuiModel) docBodyHeight(s *screen) int {
	if m.welcomeScreen(s) {
		return max(1, m.height()-7)
	}
	if n := m.bodyRows() - 1; n > 1 {
		return n
	}
	return 1
}

func (m *tuiModel) bodyHeight() int { return m.docBodyHeight(m.top()) }

// ── documents: scrolling and links ───────────────────────────────────────

func (m *tuiModel) maxScroll() int {
	s := m.top()
	if s.kind != "doc" {
		return 0
	}
	if n := len(s.doc(m.contentW()).lines) - m.docBodyHeight(s); n > 0 {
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
	links := s.doc(m.contentW()).links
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
	if links := s.doc(m.contentW()).links; len(links) > 0 && links[0].first < s.scroll+m.docBodyHeight(s) {
		s.focus = 0
	}
}

// moveFocus is ↑↓ in a document: to the next link when it's in view, otherwise
// one line of scrolling, so the text between links can still be read.
func (m *tuiModel) moveFocus(dir int) {
	s := m.top()
	links, bh := s.doc(m.contentW()).links, m.docBodyHeight(s)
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
	links := s.doc(m.contentW()).links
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

// ── projects ─────────────────────────────────────────────────────────────

// choose moves the selection on the contents; that project's mark develops.
func (m *tuiModel) choose(i int) {
	if i >= 0 && i < len(m.doc.sections) {
		m.sel = i
	}
}

// splitLabel: a link's text can carry a description after " — ".
func splitLabel(text string) (string, string) {
	if i := strings.Index(text, " — "); i >= 0 {
		return strings.TrimSpace(text[:i]), strings.TrimSpace(text[i+len(" — "):])
	}
	return text, ""
}

func kindDetail(k linkKind) string {
	switch k {
	case linkSource:
		return tuiText.SourceDetail
	case linkWeb:
		return tuiText.WebDetail
	case linkFile:
		return tuiText.FileDetail
	case linkDownloads:
		return tuiText.DownloadsDetail
	case linkHere:
		return tuiText.HereDetail
	}
	return ""
}

// linkItem turns a link into a menu row.
func linkItem(text, url string) listItem {
	kind, target := classifyLink(url)
	label, detail := splitLabel(text)
	if detail == "" {
		detail = kindDetail(kind)
	}
	l := docLink{label: label, url: url, kind: kind, target: target}
	return listItem{key: linkMarks[kind], label: label, detail: detail, link: &l}
}

// projectPage is a project's own menu: its summary, then what you can do with
// it, each a row. Text before the first link sits above the menu; commands
// and text after it sit below.
func (m *tuiModel) projectPage(i int) *screen {
	sec := m.doc.sections[i]
	s := &screen{kind: "list", title: sec.heading, accent: accentFor(i), proj: i + 1, page: true, portfolio: m.letterMode}
	for _, b := range sec.blocks {
		switch {
		case b.kind == "link":
			s.items = append(s.items, linkItem(b.text, b.url))
		case len(s.items) == 0:
			s.head = append(s.head, b)
		default:
			s.tail = append(s.tail, b)
		}
	}
	if strings.HasPrefix(sec.heading, "live surfaces") && m.later != nil && m.c != nil {
		c := m.c
		go func() {
			now := liveSummary(c)
			m.send(func() { s.note = []string{tuiText.RightNow + ": " + now} })
		}()
	}
	return s
}

// openProject goes straight to a project's page, from anywhere.
func (m *tuiModel) openProject(i int) {
	if i < 0 || i >= len(m.doc.sections) {
		return
	}
	m.choose(i)
	floor := 1
	for k := len(m.stack) - 1; k >= 0; k-- {
		if m.stack[k].kind == "home" {
			floor = k + 1
			break
		}
	}
	m.stack = m.stack[:floor]
	m.push(m.projectPage(i))
}

// sub is a new screen inside the current project.
func (m *tuiModel) sub(kind, title string) *screen {
	from := m.top()
	return &screen{kind: kind, title: title, accent: from.accent, proj: from.proj, portfolio: from.portfolio}
}

// async shows a loading screen while work runs in the background, then
// replaces it with the result. Esc on the loading screen drops the result.
func (m *tuiModel) async(title string, work func() (*screen, string)) {
	m.token++
	tok := m.token
	m.push(&screen{kind: "loading", title: title, accent: m.top().accent, proj: m.top().proj, token: tok, portfolio: m.top().portfolio})
	if m.later == nil {
		return
	}
	go func() {
		scr, status := work()
		m.send(func() {
			if t := m.top(); t.kind != "loading" || t.token != tok {
				return
			}
			m.pop()
			if scr != nil {
				m.push(scr)
			} else {
				m.status = status
			}
		})
	}()
}

// send hands a result to the key loop, or drops it if the visitor has left.
func (m *tuiModel) send(f func()) {
	select {
	case m.later <- f:
	case <-m.done:
	}
}

// open does what a link says: inside the TUI wherever it can.
func (m *tuiModel) open(l docLink) {
	if strings.HasPrefix(l.target, "letter:") {
		m.openLetter(l.target)
		return
	}
	switch l.kind {
	case linkWeb:
		s := m.sub("info", tuiText.WebTitle)
		s.info = l
		m.push(s)
	case linkFile:
		s := m.sub("info", tuiText.FileTitle)
		s.info = l
		m.push(s)
	case linkImage:
		s := m.sub("image", l.label)
		s.imgURL, s.caption = l.target, l.label
		m.async(l.label, func() (*screen, string) {
			if _, err := fetchImage(l.target); err != nil {
				return nil, tuiText.NoImage
			}
			return s, ""
		})
	case linkDownloads:
		base := m.sub("list", tuiText.Downloads)
		m.async(tuiText.Downloads, func() (*screen, string) { return downloadsScreen(base) })
	case linkSource:
		base := m.sub("list", "")
		m.async(tuiText.SourceTitle, func() (*screen, string) { return sourceScreen(base, l.target) })
	case linkPlay:
		if m.letterMode && l.target == "dm" {
			m.beginLetterDraft()
			return
		}
		switch {
		case strings.HasPrefix(l.target, "tool:"):
			m.openTool(strings.TrimPrefix(l.target, "tool:"))
		default:
			m.intent = &tuiIntent{kind: l.target}
		}
	case linkHere:
		m.openHere(l)
	}
}

// openHere reads something inside the TUI.
func (m *tuiModel) openHere(l docLink) {
	c, v := m.c, m.v
	reader := func(title string, text func() string) {
		s := m.sub("doc", title)
		m.async(title, func() (*screen, string) {
			if c == nil {
				return nil, tuiText.Unreachable
			}
			s.blocks = plainBlocks(text())
			return s, ""
		})
	}
	switch t := l.target; {
	case t == "case":
		if m.letterMode && m.caseDoc.title == "" && len(m.caseDoc.sections) == 0 && c != nil {
			s := m.sub("doc", "nus · case study")
			m.async(s.title, func() (*screen, string) { s.blocks = flatten(parseGemDoc(c.Portfolio("portfolio-nus"))); return s, "" })
			return
		}
		s := m.sub("doc", "nus · case study")
		s.blocks = flatten(m.caseDoc)
		m.push(s)
	case t == "board":
		base := m.sub("list", tuiText.BoardTitle)
		m.async(tuiText.BoardTitle, func() (*screen, string) {
			if c == nil {
				return nil, tuiText.Unreachable
			}
			return boardScreen(base, c), ""
		})
	case t == "room":
		reader(l.label, func() string { return c.renderRoom() })
	case t == "feed":
		reader(l.label, func() string { return c.renderFeed() })
	case t == "mail":
		reader(l.label, func() string { return c.RenderMail(v) })
	case strings.HasPrefix(t, "page:"):
		reader(l.label, func() string { return c.RenderPage(strings.TrimPrefix(t, "page:")) })
	case strings.HasPrefix(t, "gh:"):
		s := m.sub("doc", l.label)
		m.async(l.label, func() (*screen, string) { return sourceFileScreen(s, strings.TrimPrefix(t, "gh:")) })
	default: // a .gmi or text page on cbassuarez.com
		s := m.sub("doc", l.label)
		m.async(l.label, func() (*screen, string) {
			text, err := fetchSiteText(t)
			if err != nil {
				return nil, tuiText.Unreachable
			}
			if strings.HasSuffix(strings.ToLower(t), ".gmi") {
				d := parseGemDoc(text)
				if d.title != "" {
					s.title, d.title = d.title, ""
				}
				s.blocks = flatten(d)
			} else {
				s.blocks = plainBlocks(text)
			}
			return s, ""
		})
	}
}

// openTool starts one of the interactive pieces (ssh:// links).
func (m *tuiModel) openTool(name string) {
	if open, ok := tools[name]; ok {
		open(m)
		return
	}
	m.status = tuiText.Unreachable
}

// tools are filled in by the files that define them (tui_dmosh.go and others).
var tools = map[string]func(m *tuiModel){}

// ── keys ─────────────────────────────────────────────────────────────────

func digitKey(key string, n int) int {
	if len(key) == 1 && key[0] >= '1' && key[0] <= '9' {
		if d := int(key[0] - '1'); d < n {
			return d
		}
	}
	return -1
}

func isBack(key string) bool {
	switch key {
	case "\x1b", "\x7f", "\x08":
		return true
	}
	return false
}

func isLeft(key string) bool  { return key == "\x1b[D" || key == "\x1bOD" || key == "h" }
func isRight(key string) bool { return key == "\x1b[C" || key == "\x1bOC" || key == "l" }
func isUp(key string) bool    { return key == "\x1b[A" || key == "\x1bOA" || key == "k" }
func isDown(key string) bool  { return key == "\x1b[B" || key == "\x1bOB" || key == "j" }
func isEnter(key string) bool { return key == "\r" || key == "\n" }

// keyHandlers lets a tool's screen take its own keys first (text input, playback).
var keyHandlers = map[string]func(m *tuiModel, s *screen, key string) bool{}

// handle applies one key. Anything that needs the ssh session becomes an intent.
func (m *tuiModel) handle(key string) {
	m.status = ""
	s := m.top()
	if m.letterMode && (key == "\x02" || m.railFocus) {
		if s.kind == "letter-sending" {
			m.status = "sending is already in progress; leaving cannot recall it."
			return
		}
		if m.railFocus && (key == "q" || key == "\x03") {
			m.quit = true
			return
		}
		if m.handleRail(key) {
			return
		}
	}
	if s.blog && m.blogKey(s, key) {
		return
	}
	if h, ok := keyHandlers[s.kind]; ok && h(m, s, key) {
		return
	}
	if m.letterMode && m.handleLetterKey(key) {
		return
	}
	switch key {
	case "q", "\x03", "\x04":
		m.quit = true
		return
	case "m":
		m.intent = &tuiIntent{kind: "dm"}
		return
	}
	if s.kind == "loading" {
		if isBack(key) || isLeft(key) {
			m.pop()
		}
		return
	}
	configureSelected := s.kind == "list" && s.sel >= 0 && s.sel < len(s.items) && s.items[s.sel].link != nil && s.items[s.sel].link.target == "tool:tenney/configure"
	if isEnter(key) && !configureSelected && m.clock != nil && m.clock().Sub(s.shownAt) < doublePress {
		return
	}
	if (!m.letterMode || s.portfolio) && s.kind != "home" {
		if d := digitKey(key, len(m.doc.sections)); d >= 0 {
			m.openProject(d)
			return
		}
	}
	switch s.kind {
	case "home":
		switch {
		case isBack(key) && len(m.stack) > 1:
			m.pop()
		case isUp(key) || key == "\x1b[Z":
			m.choose(m.sel - 1)
		case isDown(key) || key == "\t":
			m.choose(m.sel + 1)
		case isEnter(key) || isRight(key) || key == " ":
			m.openProject(m.sel)
		default:
			if d := digitKey(key, len(m.doc.sections)); d >= 0 {
				m.openProject(d)
			}
		}
	case "list":
		var it *listItem
		if s.sel >= 0 && s.sel < len(s.items) {
			it = &s.items[s.sel]
		}
		switch {
		case isUp(key) || key == "\x1b[Z":
			if s.sel > 0 {
				s.sel--
			}
		case isDown(key) || key == "\t":
			if s.sel < len(s.items)-1 {
				s.sel++
			}
		case it != nil && it.adjust != nil && (isLeft(key) || isRight(key)):
			if isLeft(key) {
				it.adjust(-1)
			} else {
				it.adjust(1)
			}
		case isBack(key) || isLeft(key):
			m.pop()
		case it != nil && (isEnter(key) || isRight(key)):
			switch {
			case it.enter != nil:
				it.enter(m)
			case it.link != nil:
				m.open(*it.link)
			case it.adjust != nil:
				it.adjust(1)
			}
		case key == "y" && it != nil && it.link != nil:
			m.intent = &tuiIntent{kind: "copy", text: infoCopyText(*it.link)}
		}
	case "doc":
		links := s.doc(m.contentW()).links
		bh := m.docBodyHeight(s)
		switch {
		case isBack(key) || isLeft(key):
			m.pop()
			return
		case isUp(key):
			m.moveFocus(-1)
		case isDown(key):
			m.moveFocus(1)
		case key == " " || key == "\x1b[6~" || key == "f":
			s.scroll += bh - 1
			s.focus = -1
		case key == "b" || key == "\x1b[5~":
			s.scroll -= bh - 1
			s.focus = -1
		case key == "g" || key == "\x1b[H":
			s.scroll, s.focus = 0, -1
		case key == "G" || key == "\x1b[F":
			s.scroll, s.focus = m.maxScroll(), -1
		case key == "\t":
			m.focusLink(1)
		case key == "\x1b[Z":
			m.focusLink(-1)
		case isEnter(key) || isRight(key):
			if s.focus >= 0 && s.focus < len(links) {
				m.open(links[s.focus])
			} else if len(links) > 0 {
				m.focusLink(1)
			}
		case key == "y":
			if s.focus >= 0 && s.focus < len(links) {
				m.intent = &tuiIntent{kind: "copy", text: infoCopyText(links[s.focus])}
			}
		}
	case "image":
		if isBack(key) || isLeft(key) || isEnter(key) {
			m.pop()
		}
	case "info":
		switch {
		case isBack(key) || isLeft(key):
			m.pop()
		case key == "y" || isEnter(key):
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
	return bg(colour) + fg(routeInk(colour)) + sgrBold + padTo(" "+clip(text, width-2), width) + sgrReset
}

func ornament(width int) string {
	pattern := []rune(tuiText.Ornament)
	if width < len(pattern) {
		pattern = pattern[:width]
	}
	return fg(colOrnament) + string(pattern) + sgrReset
}

func (m *tuiModel) siteBand() string {
	title := m.doc.title
	if m.top().blog {
		title = "blog"
	}
	return band(strings.TrimSpace(tuiText.Band)+"  ·  "+title, colCobalt, m.width())
}

func (m *tuiModel) keysWithRange(keys string) string {
	return strings.ReplaceAll(keys, "{n}", fmt.Sprintf("1–%d", len(m.doc.sections)))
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

func (m *tuiModel) fill(lines, footer []string) []string {
	h := m.height()
	for len(lines) < h-len(footer) {
		lines = append(lines, "")
	}
	lines = lines[:h-len(footer)]
	return append(lines, footer...)
}

// block lays out rows the way the contents does: a bar beside the first
// barRows rows when chosen, the marks' column, two spaces, then the text.
func (m *tuiModel) block(chosen bool, colour, markColour int, left, right []string, rows, barRows int) []string {
	markW := m.markW()
	if m.top().blog {
		markW = 0
	}
	out := make([]string, rows)
	for r := range out {
		bar := " "
		if chosen && r < barRows {
			bar = fg(colour) + "▌" + sgrReset
		}
		l, rt := "", ""
		if r < len(left) && markW > 0 {
			l = fg(markColour) + left[r] + sgrReset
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

// frame draws the whole screen: every line at most m.w wide, exactly m.h lines.
func (m *tuiModel) frame() []string {
	m.nativePlate = nil
	s := m.top()
	if m.welcomeScreen(s) && (s.kind == "doc" || s.kind == "image" || s.kind == "letter-compose" || s.kind == "letter-sending" || s.kind == "loading" || s.kind == "info") {
		return m.letterFrame()
	}
	if s.kind == "home" {
		return m.homeFrame()
	}
	var content []string
	keys, position := m.keysWithRange(tuiText.ListKeys), ""
	switch s.kind {
	case "list":
		content, keys = m.listContent(s)
	case "doc":
		content, keys, position = m.docContent(s)
	case "walk":
		return m.walkFrame()
	case "plates":
		content, keys, position = m.plateContent(s)
	case "image":
		content, keys = m.imageContent(s), tuiText.ImageKeys
	case "info":
		content, keys = m.infoContent(s), tuiText.InfoKeys
	case "loading":
		content, keys = []string{chip(clip(s.title, m.contentW()-2), s.accent), "", tuiText.Loading}, tuiText.LoadingKeys
		for _, n := range s.note {
			content = append(content, clip(n, m.contentW()))
		}
	default:
		if draw, ok := toolFrames[s.kind]; ok {
			content, keys, position = draw(m, s)
		}
	}
	lines := []string{m.siteBand(), ""}
	var mark []string
	if s.proj > 0 {
		mark = m.theMarks().lines(s.proj-1, true)
	}
	lines = append(lines, m.block(true, s.accent, s.accent, mark, content, m.bodyRows(), m.blockRows())...)
	return m.fill(lines, m.footer(keys, position))
}

// toolFrames draw a tool's own screens (filled in by the tools' files).
var toolFrames = map[string]func(m *tuiModel, s *screen) ([]string, string, string){}

// homeFrame is the contents: every project a block, its mark beside its name
// and summary. The chosen one has a bar and a chip, and its mark in colour.
func (m *tuiModel) homeFrame() []string {
	mk, h := m.theMarks(), m.blockRows()
	textW := m.contentW()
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
		markColour := colMuted
		if i == m.sel {
			markColour = accentFor(i)
		}
		body = append(body, m.block(i == m.sel, accentFor(i), markColour, mk.lines(i, false), right, h, h)...)
		if i == m.sel {
			selEnd = len(body)
		}
		body = append(body, "")
	}
	room := m.bodyRows()
	start := selTop // the earliest entry that still keeps the chosen one in view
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

func sectionBlurb(blocks []gemBlock) string {
	for _, b := range blocks {
		if b.kind == "text" {
			return b.text
		}
	}
	return ""
}

func sectionImage(sec gemSection) string {
	for _, b := range sec.blocks {
		if b.kind == "link" && isImageURL(b.url) && ownURL(b.url) {
			return b.url
		}
	}
	return ""
}

// listContent: the chip, the head text, the menu (the chosen row a chip with
// its description under it), then the tail. Scrolls to keep the chosen row in view.
func (m *tuiModel) listContent(s *screen) ([]string, string) {
	cw := m.contentW()
	var head []string
	if len(s.head) > 0 {
		head = renderDoc(s.head, cw, s.accent).lines
	}
	for _, n := range s.note {
		for _, l := range wrapWords(n, cw, "", "") {
			head = append(head, sgrItalic+l+sgrReset)
		}
	}
	if len(head) > 0 {
		head = append(head, "")
	}
	var rows []string
	selRow, selEnd := 0, 0
	for i, it := range s.items {
		label := it.label
		if it.value != nil {
			label += "   ‹ " + it.value() + " ›"
		}
		noteW := 0
		if it.note != "" {
			noteW = utf8.RuneCountInString(it.note) + 2
		}
		if i == s.sel {
			selRow = len(rows)
			row := chip(clip(it.key+"  "+label, cw-2-noteW), s.accent)
			if it.note != "" {
				row = padTo(row, cw-noteW+2) + it.note
			}
			rows = append(rows, row)
			detail := it.detail
			if it.explain != nil {
				detail = it.explain()
			}
			for _, d := range wrapWords(detail, cw-4, "", "") {
				rows = append(rows, "    "+d)
			}
			selEnd = len(rows)
		} else {
			row := tag(it.key, s.accent) + "  " + clip(label, cw-4-noteW)
			if it.note != "" {
				row = padTo(row, cw-noteW+2) + it.note
			}
			rows = append(rows, row)
		}
	}
	var tail []string
	if len(s.tail) > 0 {
		tail = append([]string{""}, renderDoc(s.tail, cw, s.accent).lines...)
	}
	all := append(append(append([]string{}, head...), rows...), tail...)
	room := m.bodyRows() - 1
	start := 0
	if end := len(head) + selEnd; end > room {
		start = end - room
		if first := len(head) + selRow; start > first {
			start = first
		}
	}
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	for i := start; i < len(all) && i < start+room; i++ {
		out = append(out, all[i])
	}
	keys := m.keysWithRange(tuiText.ListKeys)
	if s.blog {
		keys = "↑↓ choose · enter read · q leave"
		if cw < 34 {
			keys = "↑↓  enter read  q quit"
		}
		if m.letterMode {
			keys = "↑↓ choose · enter read · esc back · q leave"
			if cw < 44 {
				keys = "enter read · esc back"
			}
		}
	}
	if s.page {
		keys = m.keysWithRange(tuiText.PageKeys)
	}
	if s.sel < len(s.items) && s.items[s.sel].adjust != nil {
		keys = tuiText.SettingKeys
	}
	return out, keys
}

func (m *tuiModel) docContent(s *screen) ([]string, string, string) {
	cw := m.contentW()
	r := s.doc(cw)
	content := []string{chip(clip(s.title, cw-2), s.accent)}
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
	for i := range r.plates {
		m.paintPlate(&r.plates[i], content[1:], s.scroll)
	}
	keys := m.keysWithRange(tuiText.DocKeys)
	if s.blog {
		keys = "↑↓ scroll · space page · n notes · w web · esc back · q leave"
		if cw < 64 {
			keys = "space page · esc back · q quit"
		}
		if cw < 33 {
			keys = "↑↓  esc back  q"
		}
		if s.info.url == walkPage {
			keys = "space page · p sound · i prints · n notes · w web · esc back · q quit"
			if cw < 74 {
				keys = "p sound · i prints · n notes · w web · esc back · q"
			}
			if cw < 58 {
				keys = "p sound · i prints · esc back"
			}
			if cw < 36 {
				keys = "p sound  i art  q"
			}
			if len(r.plates) == 0 {
				keys = "space page · p sound · esc back"
				if cw < 36 {
					keys = "p sound · esc back"
				}
			}
			if m.walkRoom != nil {
				content[0] = chip(clip(m.walkRoom.walkLabel(), cw-2), s.accent)
			}
		}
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
	return content, keys, position
}

// shownURL is a link's address as the footer shows it.
func shownURL(l docLink) string {
	if strings.HasPrefix(l.url, geminiHost) {
		return strings.TrimPrefix(l.url, geminiHost)
	}
	return strings.TrimPrefix(l.url, "https://")
}

func (m *tuiModel) imageContent(s *screen) []string {
	cw := m.contentW()
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	if img := cachedImage(s.imgURL); img != nil {
		out = append(out, drawImage(s.imgURL, img, cw, m.bodyRows()-3)...)
	} else {
		out = append(out, clip(tuiText.NoImage, cw))
	}
	return append(out, sgrItalic+clip(s.caption, cw)+sgrReset)
}

func (m *tuiModel) infoContent(s *screen) []string {
	cw := m.contentW()
	l := s.info
	out := []string{chip(clip(s.title, cw-2), s.accent), ""}
	for _, t := range wrapWords(l.label, cw, "", "") {
		out = append(out, sgrBold+t+sgrReset)
	}
	out = append(out, "")
	body := tuiText.WebBody
	if l.kind == linkFile {
		body = tuiText.FileBody
	}
	out = append(out, wrapWords(body, cw, "", "")...)
	out = append(out, "")
	for _, piece := range hardWrap(l.url, cw) {
		out = append(out, fg(s.accent)+sgrUnder+link(l.url, piece)+sgrReset)
	}
	if l.kind == linkFile {
		out = append(out, "")
		for _, piece := range hardWrap("curl -LO "+l.url, cw-2) {
			out = append(out, bg(colCode)+fg(colGold)+padTo(" "+piece, cw)+sgrReset)
		}
	}
	return out
}
