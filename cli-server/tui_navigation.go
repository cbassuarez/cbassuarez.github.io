package main

// The site stays a document. The terminal has a stable wayfinding rail and
// keeps the portfolio's existing project menus, marks and working tools.
import "strings"

const (
	mtaBlue = 1000 + iota
	mtaRed
	mtaGreen
	mtaOrange
	mtaPurple
	mtaYellow
	mtaGray
	mtaTurquoise
)

var mtaRGB = map[int][3]int{
	mtaBlue: {0, 98, 207}, mtaRed: {216, 34, 51}, mtaGreen: {0, 153, 82},
	mtaOrange: {235, 104, 0}, mtaPurple: {154, 56, 161}, mtaYellow: {246, 188, 38},
	mtaGray: {124, 133, 140}, mtaTurquoise: {0, 142, 183},
}

// MTA's current official palette: https://www.mta.info/document/168976
// White type on black follows NYCT signage; yellow badges use black type.
func routeInk(colour int) int {
	if colour == mtaYellow || colour == mtaOrange || colour == mtaGreen {
		return 16
	}
	return colWhite
}

type portfolioPayload struct{ doc, caseDoc gemDoc }

const blogRoute = 5

var railLabels = [...]string{"welcome", "portfolio", "String", "write to seb", "replies", "blog"}

func (m *tuiModel) welcomeScreen(s *screen) bool { return m.letterMode && !s.portfolio && !s.blog }
func (m *tuiModel) railWidth() int {
	if m.letterMode && m.w >= 100 && m.h >= 18 {
		return 22
	}
	return 0
}
func (m *tuiModel) activeRoute() int {
	s := m.top()
	if s.blog {
		return blogRoute
	}
	if s.kind == "letter-compose" || s.kind == "letter-sending" || s.title == "before sending" || s.title == "after writing" {
		return 3
	}
	if s.title == "replies" {
		return 4
	}
	if s.portfolio {
		return 1
	}
	return 0
}
func (m *tuiModel) navigate(route int) {
	m.railFocus = false
	if m.top().blog {
		if route == blogRoute {
			return
		}
		m.endWalk()
		for len(m.stack) > 1 && m.top().blog {
			m.pop()
		}
	}
	if route != 1 {
		m.savePortfolioVisit()
	}
	switch route {
	case 0:
		if m.top().portfolio {
			m.portfolioVisit = append([]*screen(nil), m.stack...)
		}
		m.stack = m.stack[:1]
	case 1:
		m.openPortfolio()
	case 2:
		m.intent = &tuiIntent{kind: "string"}
	case 3:
		m.beginLetterDraft()
	case 4:
		m.openLetter("letter:mail")
	case blogRoute:
		m.openLetter("letter:blog")
	}
}
func (m *tuiModel) openPortfolio() {
	if m.top().portfolio && m.activeRoute() == 1 {
		return
	}
	m.savePortfolioVisit()
	if len(m.portfolioVisit) > 1 {
		m.stack = append([]*screen(nil), m.portfolioVisit...)
		if m.top().kind == "doc" {
			m.ensureVisible()
		}
		return
	}
	if len(m.doc.sections) > 0 {
		m.push(&screen{kind: "home", title: "portfolio", accent: mtaBlue, portfolio: true, focus: -1})
		return
	}
	c := m.c
	m.async("portfolio", func() (*screen, string) {
		if c == nil {
			return nil, tuiText.Unreachable
		}
		p := portfolioPayload{parseGemDoc(c.Portfolio("portfolio")), parseGemDoc(c.Portfolio("portfolio-nus"))}
		if len(p.doc.sections) == 0 {
			return nil, tuiText.Unreachable
		}
		return &screen{kind: "home", title: "portfolio", accent: mtaBlue, portfolio: true, tool: p}, ""
	})
}
func (m *tuiModel) handleRail(key string) bool {
	if key == "\x02" {
		m.railFocus = !m.railFocus
		m.railSel = m.activeRoute()
		return true
	}
	if !m.railFocus {
		return false
	}
	switch {
	case key == "\x1b":
		m.railFocus = false
	case isUp(key) || key == "\x1b[Z":
		m.railSel = (m.railSel + len(railLabels) - 1) % len(railLabels)
	case isDown(key) || key == "\t":
		m.railSel = (m.railSel + 1) % len(railLabels)
	case isEnter(key) || isRight(key):
		m.navigate(m.railSel)
	case key == "q" || key == "\x03":
		return false
	}
	return true
}
func (m *tuiModel) fullFrame() []string {
	content := m.frame()
	railW := m.railWidth()
	if railW > 0 {
		active := m.activeRoute()
		colours := []int{mtaBlue, mtaRed, mtaGreen, mtaOrange, mtaPurple, mtaTurquoise}
		first := min(4, len(content)-5-2*(len(railLabels)-1))
		for row := range content {
			left := ""
			switch row {
			case 0:
				left = sgrBold + "seb suarez" + sgrReset
			case 1:
				left = "ssh.cbassuarez.com"
			}
			for i, label := range railLabels {
				if row == first+i*2 {
					marker := " "
					if active == i {
						marker = "▌"
					}
					if m.railFocus && m.railSel == i {
						marker = "▶"
					}
					left = fg(colours[i]) + marker + " " + sgrBold + fg(colWhite) + label + sgrReset
				}
			}
			if row == len(content)-4 {
				left = "ctrl-b menu"
				if m.top().kind == "letter-sending" {
					left = "sending…"
				}
			}
			if row == len(content)-3 && m.railFocus {
				left = "↑↓ choose · ↵ open"
			}
			if row == len(content)-1 {
				left = "q leave"
			}
			content[row] = " " + padTo(left, railW-3) + fg(mtaGray) + "│" + sgrReset + " " + content[row]
		}
	} else if m.letterMode && m.railFocus {
		// A short terminal gets the same navigation as an explicit overlay.
		h, w := m.height(), m.width()
		content = make([]string, h)
		content[0] = sgrBold + "menu" + sgrReset
		for i, label := range railLabels {
			if i+2 < h-2 {
				mark := "  "
				if i == m.railSel {
					mark = "▶ "
				}
				content[i+2] = mark + label
			}
		}
		content[h-2] = clip("↑↓ choose · enter open", w)
		content[h-1] = clip("esc back · q leave", w)
	}
	return mtaFrame(content, m.width()+railW)
}

func mtaFrame(content []string, width int) []string {
	// Every cell has an explicit black ground and white default ink. An inline
	// reset resumes that base instead of exposing the visitor's terminal theme.
	for i, line := range content {
		base := bg(16) + fg(colWhite)
		line = strings.ReplaceAll(line, sgrReset, sgrReset+base)
		content[i] = base + padTo(line, width) + sgrReset
	}
	return content
}

func (m *tuiModel) savePortfolioVisit() {
	for i := len(m.stack) - 1; i > 0; i-- {
		s := m.stack[i]
		if s.portfolio && s.title != "replies" && s.title != "after writing" {
			m.portfolioVisit = append([]*screen(nil), m.stack[:i+1]...)
			return
		}
	}
}
