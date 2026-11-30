package main

import (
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
	if len(lines) > m.h && m.h >= 8 {
		t.Errorf("%s: %d lines in a %d-line terminal", where, len(lines), m.h)
	}
	for _, l := range lines {
		if w := visibleWidth(l); w > m.w && m.w >= 20 {
			t.Errorf("%s: line %d wide in %d columns: %q", where, w, m.w, l)
		}
	}
}

func TestTUIFitsEveryTerminalSizeInEveryView(t *testing.T) {
	p, c := loadPortfolio(t)
	for _, size := range [][2]int{{40, 12}, {80, 24}, {132, 50}, {20, 8}} {
		m := newTUIModel(p, c, size[0], size[1])
		where := func(v string) string { return v + " at " + strings.Repeat("", 0) + string(rune('0'+size[0]/10)) }
		checkFrame(t, m, where("home"))
		for i := range m.doc.sections {
			m.view, m.sel, m.scroll = viewEntry, i, 0
			checkFrame(t, m, where("entry "+m.doc.sections[i].heading))
			m.handle("G")
			checkFrame(t, m, where("entry bottom "+m.doc.sections[i].heading))
		}
		m.view, m.scroll = viewCase, 0
		checkFrame(t, m, where("case top"))
		m.handle("G")
		checkFrame(t, m, where("case bottom"))
	}
}

func TestTUINavigation(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 80, 24)
	if len(m.doc.sections) != 8 {
		t.Fatalf("expected 7 projects plus reach me, got %d sections", len(m.doc.sections))
	}
	m.handle("\x1b[B")
	m.handle("\x1b[B")
	m.handle("\r")
	if m.view != viewEntry || !strings.HasPrefix(m.current().heading, "dmosh") {
		t.Fatalf("down, down, enter should open dmosh; got view %d %q", m.view, m.current().heading)
	}
	m.handle("\x1b")
	if m.view != viewHome {
		t.Fatal("esc goes back home")
	}
	m.handle("1")
	if !m.isNus() || m.view != viewEntry {
		t.Fatal("1 opens nus")
	}
	m.handle("c")
	if m.view != viewCase {
		t.Fatal("c opens the case study from nus")
	}
	m.handle("G")
	if m.scroll != m.maxScroll() || m.scroll == 0 {
		t.Fatalf("G scrolls to the end of the case study (scroll %d of %d)", m.scroll, m.maxScroll())
	}
	m.handle("\x1b")
	if m.view != viewEntry {
		t.Fatal("esc from the case study returns to nus")
	}
	m.handle("\x1b")
	m.handle("7")
	if !m.isLive() {
		t.Fatalf("7 is live surfaces, got %q", m.current().heading)
	}
	m.handle("s")
	if m.action != "string" {
		t.Fatal("s on live surfaces plays String")
	}
	m.action = ""
	m.handle("m")
	if m.action != "dm" {
		t.Fatal("m writes to seb from anywhere")
	}
	m.handle("q")
	if !m.quit {
		t.Fatal("q quits")
	}
}

func TestTUIHasNoColour(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 80, 24)
	all := strings.Join(m.frame(), "\n")
	m.view = viewCase
	all += strings.Join(m.body(), "\n")
	for _, code := range []string{"\x1b[3", "\x1b[4", "\x1b[9", "\x1b[38", "\x1b[48"} {
		if strings.Contains(strings.ReplaceAll(all, sgrUnder, ""), code) {
			t.Fatalf("found colour code %q: hierarchy must come from weight, case and shape", code)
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
