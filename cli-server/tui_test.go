package main

import (
	"image"
	"image/color"
	"os"
	"strings"
	"testing"
	"time"
)

func loadPortfolio(t *testing.T) (string, string) {
	t.Helper()
	p, err := os.ReadFile("../public/.well-known/portfolio.gmi")
	if err != nil {
		t.Fatal(err)
	}
	c, err := os.ReadFile("../public/.well-known/portfolio-nus.gmi")
	if err != nil {
		t.Fatal(err)
	}
	return string(p), string(c)
}

func checkFrame(t *testing.T, m *tuiModel, where string) {
	t.Helper()
	lines := m.frame()
	if len(lines) != m.height() {
		t.Errorf("%s: %d lines, want exactly %d", where, len(lines), m.height())
	}
	for _, l := range lines {
		if w := visibleWidth(l); w > m.width() {
			t.Errorf("%s: line %d wide in %d columns: %q", where, w, m.width(), l)
		}
	}
}

// A small synthetic picture, cached as if fetched, so frames can draw it.
func fakeImage(url string) {
	img := image.NewRGBA(image.Rect(0, 0, 64, 40))
	for y := 0; y < 40; y++ {
		for x := 0; x < 64; x++ {
			img.Set(x, y, color.RGBA{uint8(x * 4), uint8(y * 6), 120, 255})
		}
	}
	imageStore.Lock()
	imageStore.images[url] = img
	imageStore.Unlock()
}

func sectionIndex(m *tuiModel, prefix string) int {
	for i, s := range m.doc.sections {
		if strings.HasPrefix(s.heading, prefix) {
			return i
		}
	}
	return -1
}

func TestEveryScreenFitsEveryTerminal(t *testing.T) {
	p, c := loadPortfolio(t)
	for _, size := range [][2]int{{24, 10}, {40, 12}, {60, 20}, {64, 20}, {80, 24}, {100, 30}, {120, 40}, {200, 60}} {
		m := newTUIModel(p, c, size[0], size[1])
		for i := range m.doc.sections {
			m.choose(i)
			for k := 0; k < 10; k++ {
				m.tick(1.0 / tuiFPS)
			}
			checkFrame(t, m, "contents")
			m.openProject(i)
			checkFrame(t, m, "project "+m.doc.sections[i].heading)
			for k := 0; k < 8; k++ {
				m.handle("\x1b[B")
				checkFrame(t, m, "project, moving down")
			}
			m.stack = m.stack[:1]
		}
		m.openProject(1)
		doc := m.sub("doc", "nus · case study")
		doc.blocks = flatten(m.caseDoc)
		m.push(doc)
		m.handle("G")
		checkFrame(t, m, "case study bottom")
		fakeImage("https://cbassuarez.com/test.png")
		img := m.sub("image", "picture")
		img.imgURL, img.caption = "https://cbassuarez.com/test.png", "a caption"
		m.push(img)
		checkFrame(t, m, "image")
		info := m.sub("info", tuiText.FileTitle)
		info.info = docLink{label: "the paper", url: "https://cbassuarez.com/papers/concerning-human-understanding.pdf", kind: linkFile}
		m.push(info)
		checkFrame(t, m, "info")
		m.async("loading something", func() (*screen, string) { return nil, "" })
		checkFrame(t, m, "loading")
		code := m.sub("doc", "a file")
		for i := 0; i < 80; i++ {
			code.blocks = append(code.blocks, gemBlock{kind: "code", text: "   1  " + strings.Repeat("long_identifier_", 12)})
		}
		m.push(code)
		checkFrame(t, m, "source file")
	}
}

func TestLinksOpenWhereTheyShould(t *testing.T) {
	cases := []struct {
		url    string
		kind   linkKind
		target string
	}{
		{geminiHost + "/string", linkPlay, "string"},
		{geminiHost + "/dm", linkPlay, "dm"},
		{geminiHost + "/board", linkHere, "board"},
		{geminiHost + "/room", linkHere, "room"},
		{"ssh://portfolio@ssh.cbassuarez.com/dmosh", linkPlay, "tool:dmosh"},
		{"ssh://portfolio@ssh.cbassuarez.com/tenney/scales", linkPlay, "tool:tenney/scales"},
		{"https://github.com/cbassuarez/dmosh", linkSource, "cbassuarez/dmosh"},
		{"https://github.com/cbassuarez/viable-prompt-protocol/blob/main/spec/latest/spec.md", linkHere, "gh:cbassuarez/viable-prompt-protocol@main:spec/latest/spec.md"},
		{"https://cbassuarez.com/chu", linkHere, paperGemtext},
		{"https://cbassuarez.com/portfolio/nus", linkHere, "case"},
		{"https://github.com/cbassuarez/nus/releases", linkDownloads, ""},
		{"https://github.com/cbassuarez/nus/releases/tag/v0.0.3-preview.7", linkWeb, ""},
		{"https://cbassuarez.com/papers/concerning-human-understanding.pdf", linkFile, ""},
		{"https://tenney.app", linkWeb, ""},
		{"https://example.com/picture.png", linkWeb, ""},
	}
	for _, tc := range cases {
		kind, target := classifyLink(tc.url)
		if kind != tc.kind || (tc.target != "" && target != tc.target) {
			t.Errorf("%s: got %v %q, want %v %q", tc.url, kind, target, tc.kind, tc.target)
		}
	}
}

// Each project's page is a menu of what you can do with it: no pictures, and
// the research offers only the text and the PDF.
func TestProjectPagesAreMenus(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 80, 24)
	if len(m.doc.sections) != 11 {
		t.Fatalf("want Ideum, eight projects, live surfaces and reach me: got %d sections", len(m.doc.sections))
	}
	for i, sec := range m.doc.sections {
		page := m.projectPage(i)
		if len(page.items) == 0 {
			t.Errorf("%s has nothing to do", sec.heading)
		}
		for _, it := range page.items {
			if it.link != nil && it.link.kind == linkImage {
				t.Errorf("%s still offers a picture: %s", sec.heading, it.label)
			}
			if it.detail == "" {
				t.Errorf("%s: %q has no description", sec.heading, it.label)
			}
		}
	}
	research := m.projectPage(sectionIndex(m, "cybernetics"))
	if len(research.items) != 2 || research.items[0].link.kind != linkHere || research.items[1].link.kind != linkFile {
		t.Errorf("research should offer reading the paper here and downloading the PDF, got %+v", research.items)
	}
	for _, name := range []string{"dmosh", "Tenney", "Viable Prompt", "Dex"} {
		page := m.projectPage(sectionIndex(m, name))
		found := false
		for _, it := range page.items {
			if it.link != nil && it.link.kind == linkPlay && strings.HasPrefix(it.link.target, "tool:") {
				found = true
			}
		}
		if !found {
			t.Errorf("%s has no interactive tool on its menu", name)
		}
	}
}

func TestNavigation(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 80, 24)
	tenney := sectionIndex(m, "Tenney")
	for m.sel < tenney {
		m.handle("\x1b[B")
	}
	m.handle("\r")
	s := m.top()
	if s.kind != "list" || !s.page || s.proj != tenney+1 {
		t.Fatalf("enter on Tenney opens its menu; got %s page=%v proj=%d", s.kind, s.page, s.proj)
	}
	for s.items[s.sel].link == nil || s.items[s.sel].link.target != "https://tenney.app" {
		m.handle("\x1b[B")
		if s.sel == len(s.items)-1 && (s.items[s.sel].link == nil || s.items[s.sel].link.target != "https://tenney.app") {
			t.Fatal("Tenney's menu needs its app link")
		}
	}
	m.handle("\r") // tenney.app: a link out
	if m.top().kind != "info" {
		t.Fatalf("a web row shows its address, got %s", m.top().kind)
	}
	m.handle("y")
	if m.intent == nil || m.intent.kind != "copy" || m.intent.text != "https://tenney.app" {
		t.Fatalf("y copies it, got %+v", m.intent)
	}
	m.intent = nil
	m.handle("\x1b")
	if m.top() != s {
		t.Fatal("esc goes back to the menu")
	}
	m.handle("3")
	if t3 := m.top(); !t3.page || t3.proj != 3 || len(m.stack) != 2 {
		t.Fatalf("a number jumps straight to that project, got proj %d, depth %d", t3.proj, len(m.stack))
	}
	m.handle("\x1b")
	if m.top().kind != "home" || m.sel != 2 {
		t.Fatalf("esc from a project returns to the contents with it chosen, got %s sel %d", m.top().kind, m.sel)
	}
	m.handle("q")
	if !m.quit {
		t.Fatal("q leaves")
	}
}

// An enter right after a page appears is the tail of the press that opened
// it: it must not choose the page's first row.
func TestDoublePressIgnored(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 80, 24)
	now := time.Unix(1000, 0)
	m.clock = func() time.Time { return now }
	m.openProject(sectionIndex(m, "live surfaces"))
	m.handle("\r")
	if m.intent != nil {
		t.Fatalf("an enter 0 ms after the page opened played %q", m.intent.kind)
	}
	now = now.Add(doublePress + time.Millisecond)
	m.handle("\r")
	if m.intent == nil || m.intent.kind != "string" {
		t.Fatalf("a deliberate enter plays String, got %+v", m.intent)
	}
}

// While something loads, keys do nothing except esc (which cancels): a second
// enter can never fall through to whatever appears next.
func TestKeysWhileLoading(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 80, 24)
	m.openProject(sectionIndex(m, "live surfaces"))
	m.handle("\x1b[B")
	m.handle("\r") // the board: loads in the background
	if m.top().kind != "loading" {
		t.Fatalf("the board loads in the background, got %s", m.top().kind)
	}
	for _, k := range []string{"\r", "\r", "\x1b[B", "\r"} {
		m.handle(k)
	}
	if m.top().kind != "loading" || m.intent != nil {
		t.Fatalf("keys during loading must do nothing; got %s, intent %+v", m.top().kind, m.intent)
	}
	m.handle("\x1b")
	if !m.top().page {
		t.Fatal("esc cancels loading and returns to the menu")
	}
}

func TestMarksDevelop(t *testing.T) {
	p, c := loadPortfolio(t)
	for _, size := range [][2]int{{64, 20}, {80, 24}, {120, 40}, {200, 60}} {
		m := newTUIModel(p, c, size[0], size[1])
		mk := m.theMarks()
		if mk == nil || len(mk.frames) != len(m.doc.sections) {
			t.Fatalf("%v: want artwork for all %d portfolio entries", size, len(m.doc.sections))
		}
		if text := m.contentW(); text < size[0]*6/10 {
			t.Errorf("%v: the marks leave the text only %d columns", size, text)
		}
		dmosh := sectionIndex(m, "dmosh")
		m.choose(dmosh)
		steps := 0
		for !mk.settled(m.sel) && steps < 20 {
			m.tick(1.0 / tuiFPS)
			steps++
		}
		if steps > len(mk.frames[dmosh]) {
			t.Errorf("%v: developing took %d steps", size, steps)
		}
		for i := range mk.frames {
			want := 0
			if i == dmosh {
				want = mk.full(i)
			}
			if mk.level[i] != want {
				t.Errorf("%v: mark %d at level %d, want %d", size, i, mk.level[i], want)
			}
		}
		if m.tick(1.0 / tuiFPS) {
			t.Errorf("%v: nothing should move once the chosen mark has developed", size)
		}
	}
	if newMarks(nil, 63) != nil {
		t.Error("under 64 columns there should be no marks' column")
	}
}

func TestMarksArePlainASCII(t *testing.T) {
	entries, _ := markFS.ReadDir("marks")
	if len(entries) != 5 {
		t.Fatalf("want 5 marks, got %d files", len(entries))
	}
	for _, e := range entries {
		b, _ := markFS.ReadFile("marks/" + e.Name())
		for _, ch := range string(b) {
			if ch != '\n' && (ch < ' ' || ch > '~') {
				t.Fatalf("%s has a non-ASCII character %q", e.Name(), ch)
			}
		}
	}
}

func TestMarkdownBlocks(t *testing.T) {
	md := "# dmosh\n\na simple, effective way to datamosh video clips.\n\n[![Release](https://img.shields.io/x)](https://x)\n\n## How it works\n\n| File | Role |\n| --- | --- |\n| `src/a.ts` | Loads [ffmpeg](https://ffmpeg.org) |\n\n- one\n- two\n\n```bash\nnpm run dev\n```\n"
	b := markdownBlocks(md)
	var kinds []string
	for _, x := range b {
		kinds = append(kinds, x.kind+":"+x.text)
	}
	got := strings.Join(kinds, "|")
	for _, want := range []string{"head:dmosh", "text:a simple, effective way to datamosh video clips.", "head:How it works", "plain:File · Role", "plain:src/a.ts · Loads ffmpeg", "item:one", "pre:npm run dev"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in %s", want, got)
		}
	}
	if strings.Contains(got, "shields") {
		t.Error("badges should be dropped")
	}
}

func TestPortfolioLinksResolveInsideTheRepo(t *testing.T) {
	p, c := loadPortfolio(t)
	for _, src := range []string{p, c} {
		for _, b := range flatten(parseGemDoc(src)) {
			if b.kind != "link" || !ownURL(b.url) {
				continue
			}
			path := strings.TrimPrefix(strings.TrimPrefix(b.url, "https://cbassuarez.com"), "https://www.cbassuarez.com")
			if isImageURL(b.url) || strings.HasSuffix(path, ".pdf") || strings.HasSuffix(path, ".gmi") {
				if _, err := os.Stat("../public" + path); err != nil {
					t.Errorf("%s points to a file that isn't in public/: %v", b.url, err)
				}
			}
		}
	}
}

func TestTo256(t *testing.T) {
	if got := to256(0, 0, 0); got != 16 {
		t.Errorf("black = %d", got)
	}
	if got := to256(255, 255, 255); got != 231 {
		t.Errorf("white = %d", got)
	}
	if got := to256(128, 128, 128); got < 232 {
		t.Errorf("mid grey should use the grey ramp, got %d", got)
	}
}

func TestImageKeepsItsShape(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 160, 100)) // 16:10
	cols, rows := imageSize(img, 80, 40)
	if cols != 80 || rows != 25 {
		t.Fatalf("a 16:10 image in 80 columns should be 80×25 cells, got %d×%d", cols, rows)
	}
}

func TestSplitKeys(t *testing.T) {
	got := splitKeys("\x1b[Aab\x1b[5~é\x1b")
	want := []string{"\x1b[A", "a", "b", "\x1b[5~", "é", "\x1b"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("got %q want %q", got, want)
	}
}
