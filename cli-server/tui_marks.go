package main

// Marks: each project's own logo or wordmark, ASCII-dithered by
// scripts/tui-marks.py at several densities. Beside the contents, every mark
// sits as a faint ghost; the chosen one develops to full density in its own
// dither, in its colour, then holds still.

import (
	"embed"
	"encoding/json"
	"strconv"
	"strings"
	"sync"
)

//go:embed marks/*.json
var markFS embed.FS

// markNames maps the start of a section heading to its mark.
var markNames = []struct{ prefix, name string }{
	{"nus", "nus"}, {"Tenney", "tenney"}, {"dmosh", "dmosh"}, {"Viable Prompt", "vpp"}, {"Dex", "dex"},
}

var markSizes = []int{6, 5, 4, 3} // rows, largest first

type markData struct {
	Levels []float64             `json:"levels"`
	Sizes  map[string][][]string `json:"sizes"` // rows → one frame per level
}

var markCache sync.Map // name → *markData

func loadMark(heading string) *markData {
	for _, mn := range markNames {
		if !strings.HasPrefix(heading, mn.prefix) {
			continue
		}
		if d, ok := markCache.Load(mn.name); ok {
			return d.(*markData)
		}
		b, err := markFS.ReadFile("marks/" + mn.name + ".json")
		if err != nil {
			return authoredMark(heading)
		}
		var d markData
		if json.Unmarshal(b, &d) != nil || len(d.Levels) == 0 {
			return authoredMark(heading)
		}
		markCache.Store(mn.name, &d)
		return &d
	}
	return authoredMark(heading)
}

func artWidth(art []string) int {
	w := 0
	for _, l := range art {
		if n := len(l); n > w {
			w = n
		}
	}
	return w
}

// marks is the column of marks at one size, with each one's current density.
type marks struct {
	rows, colW int
	frames     map[int][][]string // section → frame per density, faintest first
	level      map[int]int        // section → current frame
}

// newMarks picks the largest size whose widest mark leaves the text about two
// thirds of the width. Under 64 columns there's no column, just text.
func newMarks(sections []gemSection, width int) *marks {
	if width < 64 {
		return nil
	}
	for k, rows := range markSizes {
		mk := &marks{rows: rows, frames: map[int][][]string{}, level: map[int]int{}}
		widest := 0
		for i, sec := range sections {
			d := loadMark(sec.heading)
			if d == nil {
				continue
			}
			frames := d.Sizes[strconv.Itoa(rows)]
			if len(frames) == 0 {
				continue
			}
			mk.frames[i] = frames
			widest = max(widest, artWidth(frames[len(frames)-1]))
		}
		if len(mk.frames) == 0 {
			return nil
		}
		mk.colW = widest + 2
		if mk.colW*100 <= width*32 || k == len(markSizes)-1 {
			return mk
		}
	}
	return nil
}

func (mk *marks) full(section int) int { return len(mk.frames[section]) - 1 }

// develop moves every mark one density toward where it should be: the chosen
// one full, the rest faint. It reports whether anything changed.
func (mk *marks) develop(sel int) bool {
	if mk == nil {
		return false
	}
	changed := false
	for i := range mk.frames {
		want := 0
		if i == sel {
			want = mk.full(i)
		}
		switch cur := mk.level[i]; {
		case cur < want:
			mk.level[i], changed = cur+1, true
		case cur > want:
			mk.level[i], changed = cur-1, true
		}
	}
	return changed
}

// settled: every mark is already where develop would take it.
func (mk *marks) settled(sel int) bool {
	if mk == nil {
		return true
	}
	for i := range mk.frames {
		want := 0
		if i == sel {
			want = mk.full(i)
		}
		if mk.level[i] != want {
			return false
		}
	}
	return true
}

// lines is a project's mark at its current density (or full), centred in the
// column; nil if it has none.
func (mk *marks) lines(section int, full bool) []string {
	if mk == nil || mk.frames[section] == nil {
		return nil
	}
	frames := mk.frames[section]
	art := frames[mk.level[section]]
	if full {
		art = frames[len(frames)-1]
	}
	pad := strings.Repeat(" ", (mk.colW-artWidth(frames[len(frames)-1]))/2)
	out := make([]string, len(art))
	for i, l := range art {
		out[i] = pad + l
	}
	return out
}

// ── small shared pieces ──────────────────────────────────────────────────

func shortName(heading string) string { return strings.SplitN(heading, " · ", 2)[0] }

// chip is a label on its project's colour: the chosen entry, a page's title.
func chip(text string, colour int) string {
	return bg(colour) + fg(routeInk(colour)) + sgrBold + " " + text + " " + sgrReset
}

// chipRow is a full-width coloured row: the focused link.
func chipRow(text string, colour, width int) string {
	return bg(colour) + fg(routeInk(colour)) + sgrBold + padTo(clip(text, width), width) + sgrReset
}

// tag is a row's marker: a coloured bar beside text in the terminal's own
// colour (the bar is a mark, so 3:1 is enough; the text stays readable).
func tag(num string, colour int) string {
	return fg(colour) + "▌" + sgrReset + sgrBold + num + sgrReset
}
