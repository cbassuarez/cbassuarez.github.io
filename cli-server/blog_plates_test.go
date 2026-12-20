package main

import (
	"bytes"
	"encoding/base64"
	"image/png"
	"os"
	"reflect"
	"strings"
	"testing"

	"golang.org/x/net/html"
)

func blogPrintEssay(t *testing.T) (*tuiModel, *screen) {
	t.Helper()
	c, _ := testBlog(t)
	posts := c.blogIndex()
	i := blogChoice(posts, "continue")
	if i < 0 {
		t.Fatal("essay not listed")
	}
	p := posts[i]
	m := newBlogModel(posts, 86, 32)
	m.c = c
	m.push(&screen{kind: "doc", title: p.slug, blocks: p.blocks(c), accent: mtaBlue, info: docLink{url: p.address}})
	if n := len(m.top().doc(m.contentW()).plates); n != 9 {
		t.Fatalf("expected all nine prints, got %d", n)
	}
	return m, m.top()
}

func TestBlogPlatesPublishedEdition(t *testing.T) {
	m, s := blogPrintEssay(t)
	plates := s.doc(m.contentW()).plates
	var out strings.Builder
	writeBlogArticle(&out, blogPost{address: s.info.url}, s.blocks)
	plain := strings.Join(strings.Fields(out.String()), " ")
	if strings.ContainsAny(plain, "\x1b▀▄") || strings.Contains(plain, "base64,") {
		t.Fatal("graphics leaked into the plain edition")
	}

	// Compare against the actual <img> elements, including the linked manuscript.
	src, err := os.Open("../public/blog/continue/index.html")
	if err != nil {
		t.Fatal(err)
	}
	defer src.Close()
	doc, err := html.Parse(src)
	if err != nil {
		t.Fatal(err)
	}
	i := 0
	keys := map[string]bool{}
	for n := range doc.Descendants() {
		if n.Type != html.ElementNode || n.Data != "img" {
			continue
		}
		encoded, ok := strings.CutPrefix(articleAttr(n, "src"), "data:image/png;base64,")
		if !ok {
			continue
		}
		raw, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil {
			t.Fatal(err)
		}
		img, err := png.Decode(bytes.NewReader(raw))
		if err != nil || i >= len(plates) || !reflect.DeepEqual(plates[i].plate.img, img) {
			t.Fatalf("print %d differs from its inline PNG: %v", i+1, err)
		}
		key := plates[i].plate.key
		if key == "" || keys[key] {
			t.Fatalf("unusable native key %q", key)
		}
		keys[key] = true
		alt := "[" + strings.Join(strings.Fields(articleAttr(n, "alt")), " ") + "]"
		_, plain, ok = strings.Cut(plain, alt)
		if !ok || alt == "[]" {
			t.Fatalf("print %d lost or misplaced its description", i+1)
		}
		i++
	}
	if i != len(plates) {
		t.Fatalf("%d original PNGs, %d prints", i, len(plates))
	}
}

func TestBlogPlatesUnreadableImage(t *testing.T) {
	blocks, err := parseBlogArticle(strings.NewReader(
		`<article><h1>Test</h1><img src="https://example.com/print.png" alt="Remote"><img src="data:image/png;base64,YWJj" alt="Damaged"></article>`))
	if err != nil {
		t.Fatal(err)
	}
	doc := renderDocWithPrints(blocks, 80, mtaBlue, 20)
	txt := strings.Join(doc.lines, " ")
	if len(doc.plates) != 0 || !strings.Contains(txt, "[Remote]") || !strings.Contains(txt, "[Damaged]") {
		t.Fatal("unusable sources must retain their text alternatives")
	}
}

func TestBlogPlatesPaging(t *testing.T) {
	m, s := blogPrintEssay(t)
	m.graphicsSupported = true
	plates := s.doc(m.contentW()).plates
	for _, key := range []string{" ", "b"} {
		seen := 0
		for {
			m.fullFrame()
			if p := m.nativePlate; p != nil {
				i := seen
				if key == "b" {
					i = len(plates) - 1 - seen
				}
				if seen >= len(plates) || p != plates[i].plate {
					t.Fatalf("paging %q at row %d skipped or repeated a print", key, s.scroll)
				}
				seen++
			}
			prev := s.scroll
			m.handle(key)
			if s.scroll == prev {
				break
			}
			if (key == " ") != (s.scroll > prev) {
				t.Fatalf("paging %q reversed direction at %d", key, prev)
			}
		}
		if seen != len(plates) {
			t.Fatalf("paging %q displayed %d of %d whole prints", key, seen, len(plates))
		}
	}
}

func TestBlogPlatesViewerAndReflow(t *testing.T) {
	m, s := blogPrintEssay(t)
	plates := s.doc(m.contentW()).plates
	s.scroll = plates[1].first
	check := func(index int) {
		t.Helper()
		m.graphicsSupported = true
		native := strings.Join(m.fullFrame(), "\n")
		pos := m.nativePos
		if m.nativePlate != plates[index].plate || pos.Row != 4 || pos.Col < 3 ||
			pos.Columns < 1 || pos.Rows < 1 || pos.Col+pos.Columns-1 > m.width() ||
			pos.Row+pos.Rows-1 > m.height()-2 || strings.Contains(native, "▀") {
			t.Fatalf("print %d misplaced at %dx%d: %+v", index+1, m.w, m.h, pos)
		}
		m.graphicsSupported = false
		frame := m.fullFrame()
		if m.nativePlate != nil {
			t.Fatal("native image survived fallback")
		}
		for _, line := range frame[pos.Row-1 : pos.Row-1+pos.Rows] {
			prefix, _, found := strings.Cut(line, "▀")
			if !found || visibleWidth(prefix) != pos.Col-1 || visibleWidth(line) > m.width() || strings.Count(line, "▀") != pos.Columns ||
				!strings.Contains(line, "\x1b[38;2;") || !strings.Contains(line, "\x1b[48;2;") {
				t.Fatalf("invalid fallback print %d at %dx%d", index+1, m.w, m.h)
			}
		}
	}
	check(1)
	m.handle("i")
	if m.top().kind != "plates" {
		t.Fatal("missing viewer")
	}
	check(1)
	m.handle("\x1b[D")
	check(0)
	m.handle("b")
	check(8)
	m.handle("\x1b[C")
	check(0)
	m.handle(" ")
	for _, size := range [][2]int{{24, 10}, {80, 24}, {80, 14}, {130, 42}} {
		m.resize(size[0], size[1])
		check(1)
	}
	m.handle("\x1b")
	if m.top() != s || s.scroll != s.doc(m.contentW()).plates[1].first {
		t.Fatal("leaving the resized viewer lost the reading position")
	}
	check(1)
	m.graphicsSupported = true
	m.handle("\x1b[B")
	if frame := strings.Join(m.fullFrame(), "\n"); m.nativePlate != nil || !strings.Contains(frame, "▀") {
		t.Fatal("a clipped print should use terminal cells")
	}
	m.handle("g")
	if frame := strings.Join(m.fullFrame(), "\n"); m.nativePlate != nil || strings.Contains(frame, "▀") {
		t.Fatal("stale image after returning to the top")
	}
}
