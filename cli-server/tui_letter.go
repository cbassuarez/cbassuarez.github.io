package main

// An opening in the author's voice, with passages into the actual work.
// Text remains cells; the optional photograph occupies its own graphics plane.
import (
	"bytes"
	_ "embed"
	"fmt"
	"image"
	_ "image/jpeg"
	"strings"
	"unicode/utf8"
)

//go:embed letter_plate.jpg
var letterPlateBytes []byte

func init() {
	if img, _, err := image.Decode(bytes.NewReader(letterPlateBytes)); err == nil {
		imageStore.Lock()
		imageStore.images[letterPlateURL] = img
		imageStore.Unlock()
	}
}

const letterDraftMax = 2000 // matches the receiving Worker's code-point limit

const letterAccent = mtaBlue // wayfinding blue; photograph supplies its own light

type letterComposer struct{ cursor int }
type readingAnchor struct{ block, offset int }

func newLetterModel(letter string, w, h int) *tuiModel {
	m := newTUIModel("", "", w, h)
	m.letterMode = true
	m.stack = []*screen{{kind: "doc", title: "welcome", accent: letterAccent, focus: -1, imgURL: letterPlateURL, blocks: letterBlocks(letter)}}
	m.autoFocus()
	return m
}

func letterBlocks(letter string) []gemBlock {
	// Keep the canonical paragraphs, but replace the command directory with
	// contextual actions. The plain edition retains the exact shell commands.
	d := parseGemDoc(letterOpening(letter))
	b := flatten(d)
	b = append(b, gemBlock{kind: "blank"}, gemBlock{kind: "link", text: "CONSTRUCTIONS · light, sound, and the people between", url: "letter:work"},
		gemBlock{kind: "link", text: "blog", url: "letter:blog"},
		gemBlock{kind: "blank"}, gemBlock{kind: "text", text: "String is one instrument shared with people on the site. here you can play it; sound happens in browsers with sound enabled."},
		gemBlock{kind: "link", text: "play String", url: "letter:string"}, gemBlock{kind: "blank"},
		gemBlock{kind: "text", text: "you can write to me, too. the next page explains how a reply can find you."}, gemBlock{kind: "link", text: "write to seb", url: "letter:write"},
		gemBlock{kind: "blank"}, gemBlock{kind: "text", text: "— seb"}, gemBlock{kind: "blank"},
		gemBlock{kind: "link", text: "portfolio", url: "letter:portfolio"}, gemBlock{kind: "link", text: "check for a reply", url: "letter:mail"})
	return b
}

func (m *tuiModel) letterSpread() bool {
	s := m.top()
	return s.kind == "doc" && s.imgURL != "" && m.width() >= 92 && m.height() >= 24
}
func (m *tuiModel) letterTextWidth() int {
	w := m.width() - 6
	if m.letterSpread() {
		w = m.width() - m.letterPlateMaxCols() - 10
	}
	return min(64, max(12, w))
}
func (m *tuiModel) openLetter(target string) {
	switch target {
	case "letter:blog":
		c := m.c
		m.async("blog", func() (*screen, string) {
			if c != nil {
				if posts := c.blogIndex(); len(posts) > 0 {
					return blogIndexScreen(posts), ""
				}
			}
			return nil, "The blog is unavailable right now. " + blogURL
		})
	case "letter:work":
		s := m.sub("doc", "CONSTRUCTIONS")
		s.blocks = flatten(parseGemDoc(constructionsGemtext))
		s.imgURL = letterPlateURL
		s.blocks = append([]gemBlock{{kind: "link", text: "view the installation photograph here", url: "letter:plate"}, {kind: "blank"}}, s.blocks...)
		m.push(s)
	case "letter:plate":
		s := m.sub("image", "CONSTRUCTIONS")
		s.imgURL = letterPlateURL
		s.caption = "CONSTRUCTIONS · installation photograph"
		m.push(s)
	case "letter:string":
		m.intent = &tuiIntent{kind: "string"}
	case "letter:write":
		m.beginLetterDraft()
	case "letter:mail":
		m.openHere(docLink{label: "replies", target: "mail", kind: linkHere})
	case "letter:portfolio":
		m.openPortfolio()
	case "letter:send":
		review, ok := m.top().tool.(string)
		if !ok {
			m.status = "review the message before sending."
			return
		}
		text := strings.TrimSpace(review)
		if text == "" {
			m.status = tuiText.NothingSent
			return
		}
		m.sendLetter(text)
	case "letter:edit":
		m.pop()
	case "letter:cancel":
		for len(m.stack) > 1 && (m.top().kind == "letter-compose" || m.top().title == "before sending") {
			m.pop()
		}
		m.status = "nothing sent. your draft stays here until you leave."
	}
}

func (m *tuiModel) beginLetterDraft() {
	m.savePortfolioVisit()
	m.composer = &letterComposer{cursor: len(m.draft)}
	m.push(&screen{kind: "letter-compose", title: "to seb", accent: letterAccent})
}

func (m *tuiModel) handleLetterKey(key string) bool {
	s := m.top()
	if s.kind == "letter-sending" && key != "q" && key != "\x03" {
		m.status = "the request is already sending; leaving cannot recall it."
		return true
	}
	if s.kind == "letter-compose" {
		switch key {
		case "\x1b", "\x03":
			m.pop()
			m.status = "nothing sent. your draft stays here until you leave."
		case "\x04":
			review := normalizeLetterDraft(string(m.draft))
			if review == "" {
				m.status = tuiText.NothingSent
				return true
			}
			b := []gemBlock{{kind: "text", text: dmPrompt(m.v)}, {kind: "text", text: "send it only when you're ready."}, {kind: "blank"}}
			b = append(b, plainBlocks(review)...)
			b = append(b, gemBlock{kind: "blank"}, gemBlock{kind: "link", text: "send this message", url: "letter:send"}, gemBlock{kind: "link", text: "keep editing", url: "letter:edit"}, gemBlock{kind: "link", text: "return without sending", url: "letter:cancel"})
			m.push(&screen{kind: "doc", title: "before sending", accent: letterAccent, blocks: b, tool: review})
		case "\x15":
			m.draft = nil
			m.composer.cursor = 0
		case "\x7f", "\x08":
			i := m.composer.cursor
			if i > 0 {
				m.draft = append(m.draft[:i-1], m.draft[i:]...)
				m.composer.cursor--
			}
		case "\x1b[3~":
			i := m.composer.cursor
			if i < len(m.draft) {
				m.draft = append(m.draft[:i], m.draft[i+1:]...)
			}
		case "\x1b[D", "\x1bOD":
			m.composer.cursor = max(0, m.composer.cursor-1)
		case "\x1b[C", "\x1bOC":
			m.composer.cursor = min(len(m.draft), m.composer.cursor+1)
		case "\r", "\n":
			m.insertDraft('\n')
		default:
			if utf8.RuneCountInString(key) == 1 {
				r, _ := utf8.DecodeRuneInString(key)
				if r >= 32 && r != 127 {
					m.insertDraft(r)
				}
			}
		}
		return true
	}
	if key == "m" {
		if s.title == "before sending" {
			m.pop()
			return true
		}
		m.beginLetterDraft()
		return true
	}
	// Opening a nested piece always leaves the originating screen untouched.
	if s.kind == "doc" && len(m.stack) == 1 {
		switch key {
		case "B":
			m.openLetter("letter:blog")
			return true
		case "p":
			m.openPortfolio()
			return true
		case "a":
			m.openLetter("letter:work")
			return true
		case "s":
			m.openLetter("letter:string")
			return true
		case "w":
			m.beginLetterDraft()
			return true
		}
	}
	return false
}
func (m *tuiModel) insertDraft(r rune) {
	if len(m.draft) >= letterDraftMax {
		m.status = "2,000-character limit reached; ctrl-d reviews this draft."
		return
	}
	i := m.composer.cursor
	m.draft = append(m.draft, 0)
	copy(m.draft[i+1:], m.draft[i:])
	m.draft[i] = r
	m.composer.cursor++
}

// Reflow retains the first visible semantic block, its within-block offset,
// and the link index. It applies to hidden parent pages as well as the top.
func (m *tuiModel) resize(w, h int) {
	anchors := make(map[*screen]readingAnchor)
	var screens []*screen
	seen := make(map[*screen]bool)
	for _, s := range append(append([]*screen(nil), m.stack...), m.portfolioVisit...) {
		if !seen[s] {
			seen[s] = true
			screens = append(screens, s)
		}
	}
	for _, s := range screens {
		if s.kind == "doc" {
			r := s.doc(m.screenTextWidth(s))
			a := readingAnchor{}
			for i, row := range r.blockRows {
				if row > s.scroll {
					break
				}
				a.block = i
				a.offset = s.scroll - row
			}
			anchors[s] = a
		}
	}
	m.w, m.h = w, h
	for _, s := range screens {
		s.cacheW = 0
		if a, ok := anchors[s]; ok {
			if s.blog {
				s.printHeight = min(24, m.docBodyHeight(s)-2)
			}
			r := s.doc(m.screenTextWidth(s))
			if a.block < len(r.blockRows) {
				end := len(r.lines)
				if a.block+1 < len(r.blockRows) {
					end = r.blockRows[a.block+1]
				}
				s.scroll = r.blockRows[a.block] + min(a.offset, max(0, end-r.blockRows[a.block]-1))
			}
			s.scroll = max(0, min(s.scroll, max(0, len(r.lines)-m.docBodyHeight(s))))
		}
	}
	m.clampScroll()
	if m.top().kind == "doc" && m.top().focus >= 0 {
		m.ensureVisible()
	}
}
func (m *tuiModel) screenTextWidth(s *screen) int {
	if s.blog {
		return min(76, m.inner()-2)
	}
	if !m.welcomeScreen(s) {
		if w := m.markW(); w > 0 {
			return m.inner() - w - 4
		}
		return m.inner() - 2
	}
	w := m.width() - 6
	if s.imgURL != "" && m.width() >= 92 && m.height() >= 24 {
		w = m.width() - m.letterPlateMaxCols() - 10
	}
	return min(64, max(12, w))
}

func (m *tuiModel) letterFrame() []string {
	s := m.top()
	w, h := m.width(), m.height()
	margin := 3
	cw := m.letterTextWidth()
	lines := make([]string, h)
	lines[0] = "   " + sgrBold + "seb suarez" + sgrReset
	lines[1] = "   " + fg(letterAccent) + clip(s.title, w-6) + sgrReset
	if m.railWidth() > 0 {
		lines[0] = "   " + sgrBold + clip(s.title, w-6) + sgrReset
		lines[1] = ""
	}
	var body []string
	keys := "tab links · enter open · esc back · q leave"
	if s.kind == "image" {
		if img := cachedImage(s.imgURL); img != nil {
			cols, rows := imageSize(img, w-6, h-9)
			if m.graphicsSupported {
				body = make([]string, rows)
			} else {
				for _, line := range drawImage(s.imgURL, img, cols, rows) {
					body = append(body, strings.Repeat(" ", max(0, (w-cols)/2-3))+line)
				}
			}
			body = append(body, "", clip(s.caption, w-6))
		} else {
			body = []string{"the photograph couldn't be loaded.", "the work and its source remain readable; esc returns."}
		}
		keys = "esc back · q leave"
	} else if s.kind == "letter-compose" {
		body = renderDoc(plainBlocks(dmPrompt(m.v)), w-6, letterAccent).lines
		if h < 20 {
			prompt := "private · no reply key"
			if m.v.Credential != "" {
				prompt = "private · same key"
			}
			body = []string{clip(prompt, w-6)}
		} else {
			body = append(body, "")
		}
		edit, cursorRow := letterDraftLines(m.draft, m.composer.cursor, w-6)
		room := max(1, h-7-len(body))
		start := max(0, cursorRow-room+1)
		end := min(len(edit), start+room)
		body = append(body, edit[start:end]...)
		keys = "type · ctrl-d review · esc cancel · 2,000 characters"
	} else if s.kind == "letter-sending" {
		body = []string{"sending your message…", "", "leaving cannot recall a message already sent."}
		keys = "q leaves"
	} else if s.kind == "loading" {
		body = []string{"loading…", "", "esc returns; q leaves."}
	} else if s.kind == "info" {
		body = renderDoc(plainBlocks(tuiText.WebBody+"\n\n"+s.info.url), w-6, letterAccent).lines
		keys = "y copy address · esc back · q leave"
	} else {
		r := s.doc(cw)
		end := min(len(r.lines), s.scroll+m.docBodyHeight(s))
		for i := s.scroll; i < end; i++ {
			line := r.lines[i]
			if s.focus >= 0 && s.focus < len(r.links) {
				l := r.links[s.focus]
				if i >= l.first && i < l.first+len(l.plain) {
					plain := []rune(l.plain[i-l.first])
					if len(plain) >= 2 {
						plain = plain[2:]
					}
					line = fg(letterAccent) + "▌ " + fg(colWhite) + sgrUnder + string(plain) + sgrReset
				}
			}
			body = append(body, line)
		}
		if len(m.stack) == 1 {
			keys = "B blog · p portfolio · tab links · enter open · ctrl-b menu · q leave"
			if w < 75 {
				keys = "B blog · p portfolio · tab/enter · ctrl-b menu · q leave"
			}
		}
		if m.maxScroll() > 0 {
			lines[h-3] = "   " + clip(fmt.Sprintf("%d%% · ↑↓ read · space page", s.scroll*100/max(1, m.maxScroll())), w-6)
		}
	}
	for i, line := range body {
		if i >= h-7 {
			break
		}
		lines[i+3] = strings.Repeat(" ", margin) + line
	}
	if m.letterSpread() {
		x := m.letterTextWidth() + 7
		img := cachedImage(s.imgURL)
		if img != nil {
			cols, rows := imageSize(img, min(m.letterPlateMaxCols(), w-x-3), h-10)
			if !m.graphicsSupported {
				for i, line := range drawImage(s.imgURL, img, cols, rows) {
					row := i + 4
					lines[row] = padTo(lines[row], x) + line
				}
			}
			caption := []string{"CONSTRUCTIONS", "CalArts · sodium light", "tree, night, balcony"}
			for i, text := range caption {
				row := 5 + rows + i
				if row < h-4 {
					lines[row] = padTo(lines[row], x) + clip(text, w-x-1)
				}
			}
		} else {
			lines[4] = padTo(lines[4], x) + "CONSTRUCTIONS"
			lines[5] = padTo(lines[5], x) + "photograph unavailable"
		}
	}
	if m.status != "" {
		lines[h-2] = "   " + clip(m.status, w-6)
	}
	if w < 70 {
		if s.kind == "letter-compose" {
			keys = "esc cancel · ctrl-d review"
			if w < 32 {
				keys = "esc · ^D review"
			}
		} else if s.kind == "letter-sending" {
			keys = "q leave"
		} else if len(m.stack) == 1 {
			keys = "B blog · tab/enter · q leave"
			if w < 34 {
				keys = "B blog · q leave"
			}
		} else {
			keys = "q leave · esc back"
		}
	}
	lines[h-1] = "   " + clip(keys, w-6)
	return lines
}

// letterPlate is separate from the text frame, so escapes and image bytes
// never pass through wrapping, clipping, or the row-difference renderer.
func (m *tuiModel) letterPlate() (image.Image, int, int, int, int) {
	s := m.top()
	if !m.welcomeScreen(s) || !m.graphicsSupported || (m.railFocus && m.railWidth() == 0) {
		return nil, 0, 0, 0, 0
	}
	if s.kind == "image" {
		img := cachedImage(s.imgURL)
		if img == nil {
			return nil, 0, 0, 0, 0
		}
		cols, rows := imageSize(img, m.width()-6, m.height()-9)
		return img, (m.width()-cols)/2 + 1, 4, cols, rows
	}
	if !m.letterSpread() {
		return nil, 0, 0, 0, 0
	}
	img := cachedImage(s.imgURL)
	if img == nil {
		return nil, 0, 0, 0, 0
	}
	x := m.letterTextWidth() + 7
	cols, rows := imageSize(img, min(m.letterPlateMaxCols(), m.width()-x-3), m.height()-10)
	return img, x + 1, 5, cols, rows
}

func (m *tuiModel) sendLetter(text string) {
	c, v := m.c, m.v
	m.push(&screen{kind: "letter-sending", title: "sending to seb", accent: letterAccent})
	pending := m.top()
	if c == nil {
		m.pop()
		m.status = "couldn't reach the message service. your draft is still here."
		return
	}
	go func() {
		result := c.SendDM(v, text)
		m.send(func() {
			if m.top() != pending {
				return
			}
			m.pop()
			if strings.HasPrefix(result, "sent.") {
				m.draft = nil
				for len(m.stack) > 1 && (m.top().kind == "letter-compose" || m.top().title == "before sending") {
					m.pop()
				}
			}
			m.push(&screen{kind: "doc", title: "after writing", accent: letterAccent, blocks: plainBlocks(result)})
		})
	}()
}

// Unlike prose wrapping, editing preserves spaces and tracks the insertion
// point even when the cursor moves back into an earlier paragraph.
func letterDraftLines(draft []rune, cursor, width int) ([]string, int) {
	text := string(draft[:cursor]) + "▏" + string(draft[cursor:])
	var lines []string
	cursorRow := 0
	for _, line := range strings.Split(text, "\n") {
		for _, row := range hardWrap(line, max(1, width)) {
			if strings.Contains(row, "▏") {
				cursorRow = len(lines)
			}
			lines = append(lines, row)
		}
	}
	return lines, cursorRow
}

// Match the receiving Worker's stored form before the visitor reviews it.
func normalizeLetterDraft(text string) string {
	text = strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	text = strings.Map(func(r rune) rune {
		if r < 32 && r != '\n' || r == 127 {
			return -1
		}
		return r
	}, text)
	for strings.Contains(text, "\n\n\n") {
		text = strings.ReplaceAll(text, "\n\n\n", "\n\n")
	}
	return strings.TrimSpace(text)
}

func (m *tuiModel) letterPlateMaxCols() int { return min(52, max(32, m.width()*42/100)) }
