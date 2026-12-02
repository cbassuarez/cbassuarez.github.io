package main

import (
	"bytes"
	"os"
	"strings"
	"testing"
)

func TestLetterJourneyAndReflowReturn(t *testing.T) {
	for _, size := range [][2]int{{24, 10}, {40, 12}, {80, 24}, {120, 40}, {200, 60}} {
		m := newLetterModel(FallbackLetter, size[0], size[1])
		checkFrame(t, m, "letter")
		root := m.top()
		root.focus = 0
		m.ensureVisible()
		focus := root.focus
		m.handle("\r")
		if m.top() == root || m.top().title != "CONSTRUCTIONS" {
			t.Fatal("passage should open actual work")
		}
		checkFrame(t, m, "work")
		m.resize(80, 24)
		m.resize(120, 40)
		m.handle("\x1b")
		if m.top() != root || root.focus != focus {
			t.Fatal("Back lost originating passage")
		}
		l := root.doc(m.contentW()).links[root.focus]
		if l.first < root.scroll || l.first >= root.scroll+m.docBodyHeight(root) {
			t.Fatal("originating link is no longer visible")
		}
		m.openLetter("letter:plate")
		checkFrame(t, m, "photo")
		m.handle("\x1b")
		m.handle("w")
		checkFrame(t, m, "correspondence")
		for _, k := range []string{"q", "é", " ", "a", "\r", "b"} {
			m.handle(k)
		}
		if m.quit {
			t.Fatal("q must be text while composing")
		}
		m.handle("\x04")
		if m.top().title != "before sending" || m.intent != nil {
			t.Fatal("review must not submit")
		}
		if got := m.top().tool.(string); got != "qé a\nb" {
			t.Fatalf("review payload %q", got)
		}
		checkFrame(t, m, "review")
		m.handle("m")
		m.handle("x")
		m.handle("\x04")
		if !strings.HasSuffix(m.top().tool.(string), "x") {
			t.Fatal("review should reflect edited draft")
		}
		m.openLetter("letter:cancel")
		if m.top() != root || len(m.draft) == 0 || m.intent != nil {
			t.Fatal("cancel submits or loses session draft")
		}
		m.handle("q")
		if !m.quit {
			t.Fatal("q should leave outside composition")
		}
	}
}
func TestLetterEditorKeepsInsertionPointAndSpaces(t *testing.T) {
	draft := []rune("first  line\n" + strings.Repeat("next line\n", 20))
	lines, cursor := letterDraftLines(draft, 5, 20)
	if cursor != 0 || lines[0] != "first▏  line" {
		t.Fatalf("editor loses cursor/spaces: %q @ %d", lines, cursor)
	}
	m := newLetterModel(FallbackLetter, 80, 24)
	m.draft = draft
	m.beginLetterDraft()
	m.composer.cursor = 5
	frame := strings.Join(m.frame(), "\n")
	if !strings.Contains(frame, "first▏  line") {
		t.Fatal("insertion point is offscreen")
	}
}
func TestLetterOriginalPlateAndNoInvalidHyperlinks(t *testing.T) {
	original, err := os.ReadFile("../public/media/portfolio/constructions-tree-night.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(original, letterPlateBytes) {
		t.Fatal("embedded plate differs from documentary original")
	}
	m := newLetterModel(FallbackLetter, 120, 40)
	if strings.Contains(strings.Join(m.frame(), "\n"), "\x1b]8;;letter:") {
		t.Fatal("internal actions aren't OS hyperlinks")
	}
	m.graphicsSupported = true
	img, col, row, cols, rows := m.letterPlate()
	if img == nil || col < 1 || row < 1 || cols < 1 || rows < 1 {
		t.Fatal("native image placement missing")
	}
	m.beginLetterDraft()
	if img, _, _, _, _ := m.letterPlate(); img != nil {
		t.Fatal("image must leave writing cells")
	}
}

func TestLetterDraftMatchesStoredMessage(t *testing.T) {
	m := newLetterModel(FallbackLetter, 80, 24)
	m.beginLetterDraft()
	for range letterDraftMax + 5 {
		m.handle("é")
	}
	if len(m.draft) != letterDraftMax {
		t.Fatal("draft exceeds receiving limit")
	}
	if !strings.Contains(m.status, "2,000") {
		t.Fatal("limit must be visible")
	}
	m.handle("\x04")
	if len([]rune(m.top().tool.(string))) != letterDraftMax {
		t.Fatal("review changed accepted draft")
	}
	if got := normalizeLetterDraft(" \tfirst\n\n\n\nsecond  "); got != "first\n\nsecond" {
		t.Fatalf("stored form differs %q", got)
	}
}
