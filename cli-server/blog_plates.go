package main

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	"image/png"
	"strings"

	"golang.org/x/net/html"
)

// The web edition already contains the screened plates. Keep those pixels,
// including both halves of each spread. Never fetch an image URL from HTML.
type blogPlate struct {
	img image.Image
	key string
}

func (a *articleReader) addPlate(n *html.Node, kind string) {
	alt := articleInline(n)
	a.add(kind, alt)
	if alt == "" {
		return
	}
	data, ok := strings.CutPrefix(articleAttr(n, "src"), "data:image/png;base64,")
	if !ok || len(data) > 1<<20 {
		return
	}
	raw, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width > 2048 || cfg.Height > 2048 || cfg.Width*cfg.Height > (4<<20)-a.pixels {
		return
	}
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return
	}
	a.pixels += cfg.Width * cfg.Height
	i := len(a.blocks) - 1
	a.blocks[i].plate = &blogPlate{img: img, key: fmt.Sprintf("plate-%d", i)}
}

type plateLayout struct {
	plate                   *blogPlate
	first, left, cols, rows int
	fallback                []string
}

func fitPlate(p *blogPlate, width, height, first int) plateLayout {
	cols, rows := imageSize(p.img, width, height)
	return plateLayout{plate: p, first: first, left: (width - cols) / 2, cols: cols, rows: rows}
}

func (p *plateLayout) bottom() int { return p.first + p.rows }

// Keep the reading position identical with and without graphics support.
// A partially visible print uses normal terminal cells until it fits in full.
func (m *tuiModel) paintPlate(p *plateLayout, lines []string, scroll int) {
	if p.bottom() <= scroll || p.first >= scroll+len(lines) {
		return
	}
	if m.graphicsSupported && m.nativePlate == nil && p.first >= scroll && p.bottom() <= scroll+len(lines) {
		m.nativePlate = p.plate
		m.nativePos = terminalImagePlacement{Row: p.first - scroll + 4, Col: p.left + 3, Columns: p.cols, Rows: p.rows}
		return
	}
	if p.fallback == nil {
		p.fallback = blogPrintRows(p.plate.img, p.cols, p.rows)
	}
	for row := max(p.first, scroll); row < min(p.bottom(), scroll+len(lines)); row++ {
		lines[row-scroll] = strings.Repeat(" ", p.left) + p.fallback[row-p.first]
	}
}

// Don’t strand half a picture on each of two successive pages.
func (m *tuiModel) pagePrint(s *screen, key string) bool {
	h := m.docBodyHeight(s)
	r := s.doc(m.contentW())
	step := h - 1
	switch key {
	case " ", "f", "\x1b[6~":
		next := s.scroll + step
		for _, p := range r.plates {
			if p.first > s.scroll && p.first < next && p.bottom() > s.scroll+h {
				s.scroll = p.first
				return true
			}
		}
	case "b", "\x1b[5~":
		for _, p := range r.plates {
			if p.bottom() < s.scroll+h && p.bottom() > s.scroll+1 && p.first < s.scroll {
				s.scroll = max(0, p.bottom()-h)
				return true
			}
		}
	}
	return false
}

type plateViewer struct {
	plates  []*blogPlate
	index   int
	display plateLayout
}

func (m *tuiModel) showPlates(s *screen) {
	r := s.doc(m.contentW())
	if len(r.plates) == 0 {
		return
	}
	viewer := &plateViewer{}
	for _, p := range r.plates {
		viewer.plates = append(viewer.plates, p.plate)
		if p.first < s.scroll+m.docBodyHeight(s) {
			viewer.index = len(viewer.plates) - 1
		}
	}
	m.push(&screen{kind: "plates", accent: s.accent, tool: viewer})
}

func (m *tuiModel) plateContent(s *screen) ([]string, string, string) {
	v := s.tool.(*plateViewer)
	p := v.plates[v.index]
	w, h := min(m.inner()-2, 220), min(m.bodyRows()-1, 90)
	fit := fitPlate(p, w, h, 0)
	if d := v.display; d.plate != p || d.cols != fit.cols || d.rows != fit.rows || d.left != fit.left {
		v.display = fit
	}
	lines := make([]string, h+1)
	lines[0] = chip(fmt.Sprintf("print %d / %d", v.index+1, len(v.plates)), s.accent)
	m.paintPlate(&v.display, lines[1:], 0)
	keys := "← → prints · esc back · q leave"
	if w < 35 {
		keys = "← → prints · esc"
	}
	return lines, keys, ""
}

func (m *tuiModel) plateKey(s *screen, key string) bool {
	v := s.tool.(*plateViewer)
	switch {
	case isBack(key) || key == "i" || isEnter(key):
		m.pop()
	case isRight(key) || isDown(key) || key == " ":
		v.index = (v.index + 1) % len(v.plates)
	case isLeft(key) || isUp(key) || key == "b":
		v.index = (v.index + len(v.plates) - 1) % len(v.plates)
	default:
		return false
	}
	return true
}
