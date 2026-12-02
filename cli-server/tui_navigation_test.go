package main

import (
	"strings"
	"testing"
)

func navigationModel(t *testing.T, w, h int) *tuiModel {
	t.Helper()
	p, c := loadPortfolio(t)
	m := newLetterModel(FallbackLetter, w, h)
	m.doc, m.caseDoc = parseGemDoc(p), parseGemDoc(c)
	return m
}
func checkNavigationFrame(t *testing.T, m *tuiModel, where string) {
	t.Helper()
	frame := m.fullFrame()
	if len(frame) != m.height() {
		t.Fatalf("%s: frame height %d != %d", where, len(frame), m.height())
	}
	for row, line := range frame {
		if got := visibleWidth(line); got > m.w {
			t.Fatalf("%s row%d: %d columns in raw%d", where, row, got, m.w)
		}
	}
}
func TestNavigationPortfolioStackAndProjectDigits(t *testing.T) {
	m := navigationModel(t, 120, 40)
	welcome := m.top()
	m.navigate(1)
	home := m.top()
	if home.kind != "home" || !home.portfolio || len(m.stack) != 2 {
		t.Fatal("portfolio should be real nested contents")
	}
	m.handle("3")
	project := m.top()
	if project.kind != "list" || !project.page || project.proj != 3 {
		t.Fatal("project number lost native project menu")
	}
	m.handle("2")
	if m.top().proj != 2 || len(m.stack) != 3 || m.stack[1] != home {
		t.Fatal("project jump lost portfolio stack floor")
	}
	m.handle("\x1b")
	if m.top() != home {
		t.Fatal("project Back must reach contents")
	}
	m.handle("\x1b")
	if m.top() != welcome {
		t.Fatal("contents Back must reach original welcome")
	}
	m.handle("3")
	if m.top() != welcome {
		t.Fatal("project digits must not navigate from welcome")
	}
}
func TestNavigationPortfolioSurvivesOtherRailDestinations(t *testing.T) {
	m := navigationModel(t, 120, 40)
	welcome := m.top()
	m.navigate(1)
	home := m.top()
	m.openProject(1)
	project := m.top()
	project.sel = 1
	child := m.sub("doc", "read source")
	child.blocks = plainBlocks(strings.Repeat("a real reading paragraph. ", 100))
	m.push(child)
	child.scroll = 4
	m.navigate(3)
	if m.top().kind != "letter-compose" {
		t.Fatal("write route did not open composer")
	}
	m.handle("q")
	m.handle("é")
	m.navigate(1)
	if m.top() != child || len(m.stack) != 4 || m.stack[0] != welcome || m.stack[1] != home || m.stack[2] != project {
		t.Fatal("rail return must resume the same portfolio branch without duplicate roots")
	}
	if project.sel != 1 || child.scroll != 4 || string(m.draft) != "qé" {
		t.Fatal("rail switch lost project, reading, or draft state")
	}
	m.navigate(0)
	m.navigate(1)
	if m.top() != child {
		t.Fatal("welcome round trip lost child")
	}
}
func TestNavigationFullFramesFitAtRailBreakpoint(t *testing.T) {
	for _, size := range [][2]int{{40, 12}, {80, 24}, {99, 24}, {100, 18}, {120, 40}, {160, 40}} {
		m := navigationModel(t, size[0], size[1])
		checkNavigationFrame(t, m, "welcome")
		m.handle("\x02")
		checkNavigationFrame(t, m, "menu")
		m.handle("\x1b")
		m.navigate(1)
		checkNavigationFrame(t, m, "portfolio")
		for i := range m.doc.sections {
			m.openProject(i)
			checkNavigationFrame(t, m, "project "+m.doc.sections[i].heading)
		}
		child := m.sub("doc", "source")
		child.blocks = plainBlocks(strings.Repeat("the reader returns to this block. ", 100))
		m.push(child)
		checkNavigationFrame(t, m, "source")
		for _, w := range []int{80, 120, 99, 100, 160} {
			m.resize(w, size[1])
			checkNavigationFrame(t, m, "resized source")
		}
	}
}
func TestNavigationNarrowOverlayOwnsImageCells(t *testing.T) {
	m := navigationModel(t, 80, 24)
	m.graphicsSupported = true
	m.openLetter("letter:plate")
	if img, _, _, _, _ := m.letterPlate(); img == nil {
		t.Fatal("photo should use native plane before menu")
	}
	m.handle("\x02")
	if !m.railFocus || m.railWidth() != 0 {
		t.Fatal("test must reach narrow menu overlay")
	}
	if img, _, _, _, _ := m.letterPlate(); img != nil {
		t.Fatal("underlying native image would cover narrow menu")
	}
	m.handle("\x1b")
	if img, _, _, _, _ := m.letterPlate(); img == nil {
		t.Fatal("photo should return after dismissing menu")
	}
}
func TestNavigationComposerLettersAreText(t *testing.T) {
	m := navigationModel(t, 120, 40)
	m.navigate(3)
	for _, k := range []string{"p", "s", "w", "m", "q"} {
		m.handle(k)
	}
	if string(m.draft) != "pswmq" || m.quit || m.top().kind != "letter-compose" {
		t.Fatal("navigation consumed editor input")
	}
}

func TestNavigationSuspendedPortfolioKeepsReadingAnchorOnResize(t *testing.T) {
	m := navigationModel(t, 120, 40)
	m.navigate(1)
	m.openProject(1)
	child := m.sub("doc", "source")
	for i := 0; i < 8; i++ {
		child.blocks = append(child.blocks, gemBlock{kind: "text", text: strings.Repeat("This paragraph has a semantic place in the document. ", 6)}, gemBlock{kind: "blank"})
	}
	child.blocks = append(child.blocks, gemBlock{kind: "link", text: "return source link", url: "https://example.com/source"})
	m.push(child)
	old := child.doc(m.contentW())
	child.scroll = old.blockRows[6]
	m.navigate(0)
	m.resize(40, 12)
	m.navigate(1)
	r := child.doc(m.contentW())
	if child.scroll < r.blockRows[6] || child.scroll >= r.blockRows[7] {
		t.Fatalf("suspended reading anchor lost: scroll%d, block6 now%d..%d", child.scroll, r.blockRows[6], r.blockRows[7])
	}
}

func TestNavigationRailDoesNotLoseToolOrComposerInput(t *testing.T) {
	m := navigationModel(t, 120, 40)
	m.navigate(1)
	m.openProject(sectionIndex(m, "Viable Prompt"))
	m.openTool("vpp")
	tool := m.top()
	v := tool.tool.(*vppSession)
	for _, key := range []string{"p", "s", "w", "m", "q"} {
		m.handle(key)
	}
	if v.msg != "pswmq" {
		t.Fatal("tool text was consumed by navigation")
	}
	m.handle("\x02")
	if !m.railFocus {
		t.Fatal("ctrl-b menu was swallowed by tool input")
	}
	m.handle("\x1b[B")
	if m.railSel != 2 {
		t.Fatal("tool consumed the focused menu's arrow key")
	}
	m.handle("\x1b")
	if m.railFocus || m.top() != tool || v.msg != "pswmq" {
		t.Fatal("closing menu changed tool state")
	}
	m.navigate(3)
	compose := m.top()
	m.handle("x")
	m.handle("\x02")
	if !m.railFocus {
		t.Fatal("ctrl-b menu was swallowed by composer")
	}
	m.handle("\x1b")
	if m.railFocus || m.top() != compose || string(m.draft) != "x" {
		t.Fatal("closing menu cancelled or changed draft")
	}
}
