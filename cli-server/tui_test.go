package main

import (
	"image"
	"image/color"
	"os"
	"strings"
	"testing"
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

func TestEveryScreenFitsEveryTerminal(t *testing.T) {
	p, c := loadPortfolio(t)
	for _, size := range [][2]int{{24, 10}, {40, 12}, {80, 24}, {120, 40}, {200, 60}} {
		m := newTUIModel(p, c, size[0], size[1])
		for _, sec := range m.doc.sections {
			if u := sectionImage(sec); u != "" {
				fakeImage(u)
			}
		}
		for i := range m.doc.sections {
			m.sel = i
			checkFrame(t, m, "home")
			m.push(&screen{kind: "doc", title: m.doc.sections[i].heading, accent: accentFor(i), blocks: m.doc.sections[i].blocks})
			checkFrame(t, m, "entry "+m.doc.sections[i].heading)
			m.handle("\t")
			checkFrame(t, m, "entry with focus")
			m.handle("G")
			checkFrame(t, m, "entry bottom")
			m.pop()
		}
		m.push(&screen{kind: "doc", title: "nus · case study", accent: 167, blocks: flatten(m.caseDoc)})
		m.handle("G")
		checkFrame(t, m, "case bottom")
		m.push(&screen{kind: "image", title: "picture", accent: 33, imgURL: sectionImage(m.doc.sections[0]), caption: "a caption"})
		checkFrame(t, m, "image")
		m.push(&screen{kind: "info", title: tuiText.FileTitle, accent: 33, info: docLink{label: "the paper", url: "https://cbassuarez.com/papers/concerning-human-understanding.pdf", kind: linkFile}})
		checkFrame(t, m, "info")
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
		{geminiHost + "/board/post", linkPlay, "post"},
		{geminiHost + "/board", linkHere, "board"},
		{geminiHost + "/room", linkHere, "room"},
		{"https://cbassuarez.com/media/portfolio/tenney.png", linkImage, ""},
		{"https://cbassuarez.com/chu", linkHere, paperGemtext},
		{"https://cbassuarez.com/portfolio/nus", linkHere, "case"},
		{"https://cbassuarez.com/cli/feed", linkHere, ""},
		{"https://github.com/cbassuarez/nus/releases", linkDownloads, ""},
		{"https://github.com/cbassuarez/nus/releases/tag/v0.0.3-preview.7", linkWeb, ""},
		{"https://cbassuarez.com/papers/concerning-human-understanding.pdf", linkFile, ""},
		{"https://tenney.app", linkWeb, ""},
		{"https://example.com/picture.png", linkWeb, ""}, // only our own images are fetched
	}
	for _, tc := range cases {
		kind, target := classifyLink(tc.url)
		if kind != tc.kind || (tc.target != "" && target != tc.target) {
			t.Errorf("%s: got %v %q, want %v %q", tc.url, kind, target, tc.kind, tc.target)
		}
	}
}

func TestNavigationAndFocus(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 100, 30)
	if len(m.doc.sections) != 8 {
		t.Fatalf("want 7 projects plus reach me, got %d", len(m.doc.sections))
	}
	m.handle("\x1b[B")
	m.handle("\r")
	if m.intent == nil || m.intent.kind != "section" || m.intent.index != 1 {
		t.Fatalf("down, enter should open Tenney; got %+v", m.intent)
	}
	m.intent = nil
	m.push(&screen{kind: "doc", title: "Tenney", accent: accentFor(1), blocks: m.doc.sections[1].blocks})
	m.handle("\t")
	s := m.top()
	if s.focus != 0 {
		t.Fatalf("tab focuses the first link, got %d", s.focus)
	}
	first := s.doc(m.inner()).links[0]
	if first.kind != linkImage {
		t.Fatalf("Tenney's first link is its picture, got %v (%s)", first.kind, first.url)
	}
	m.handle("\r")
	if m.intent == nil || m.intent.kind != "open" || m.intent.target.url != first.url {
		t.Fatal("enter opens the focused link")
	}
	m.intent = nil
	m.handle("\t")
	m.handle("y")
	if m.intent == nil || m.intent.kind != "copy" {
		t.Fatal("y copies the focused link")
	}
	m.intent = nil
	m.handle("\x1b")
	if m.top().kind != "home" {
		t.Fatal("esc goes back one screen")
	}
	m.handle("7")
	if m.intent == nil || m.intent.index != 6 || !strings.HasPrefix(m.doc.sections[6].heading, "live surfaces") {
		t.Fatal("7 opens live surfaces")
	}
	m.intent = nil
	m.handle("q")
	if !m.quit {
		t.Fatal("q leaves")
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
	if got := to256(215, 0, 0); got != 16+36*4 {
		t.Errorf("red = %d", got)
	}
}

func TestImageKeepsItsShape(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 160, 100)) // 16:10
	cols, rows := imageSize(img, 80, 40)
	if cols != 80 || rows != 25 {
		t.Fatalf("a 16:10 image in 80 columns should be 80×25 cells, got %d×%d", cols, rows)
	}
	cols, rows = imageSize(img, 200, 10)
	if rows != 10 || cols != 32 {
		t.Fatalf("height-limited: got %d×%d", cols, rows)
	}
	fakeImage("https://cbassuarez.com/test.png")
	lines := drawImage("https://cbassuarez.com/test.png", cachedImage("https://cbassuarez.com/test.png"), 30, 20)
	for _, l := range lines {
		if visibleWidth(l) > 30 {
			t.Fatalf("image line too wide: %d", visibleWidth(l))
		}
	}
}

func TestSplitKeys(t *testing.T) {
	got := splitKeys("\x1b[Aab\x1b[5~é\x1b")
	want := []string{"\x1b[A", "a", "b", "\x1b[5~", "é", "\x1b"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("got %q want %q", got, want)
	}
}
