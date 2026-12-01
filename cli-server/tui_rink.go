package main

// Marks: each project's own logo or wordmark, ASCII-dithered by
// scripts/tui-marks.py, set in a column beside its entry like a contents
// page. Each drifts slowly from side to side in its own lane.

import (
	"embed"
	"math"
	"math/rand"
	"strconv"
	"strings"
)

//go:embed marks/*.txt
var markFS embed.FS

// markNames maps the start of a section heading to its mark.
var markNames = []struct{ prefix, name string }{
	{"nus", "nus"}, {"Tenney", "tenney"}, {"dmosh", "dmosh"}, {"Viable Prompt", "vpp"}, {"Dex", "dex"},
}

var markSizes = []int{6, 5, 4, 3} // rows, largest first

func markFor(heading string, rows int) []string {
	for _, mn := range markNames {
		if strings.HasPrefix(heading, mn.prefix) {
			b, err := markFS.ReadFile("marks/" + mn.name + "-" + strconv.Itoa(rows) + ".txt")
			if err != nil {
				return nil
			}
			return strings.Split(strings.TrimRight(string(b), "\n"), "\n")
		}
	}
	return nil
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

const markDrift = 0.4 // columns per second: barely moving

type puck struct {
	art   []string
	w     int
	x, vx float64 // columns from the lane's left edge; columns per second
}

// marks is the column of marks, one per project that has one.
type marks struct {
	rows, colW int
	pucks      map[int]*puck // by section
}

// newMarks picks the largest size whose widest mark leaves the text about two
// thirds of the width. Under 64 columns there's no column, just text.
func newMarks(sections []gemSection, width int, seed int64) *marks {
	if width < 64 {
		return nil
	}
	rng := rand.New(rand.NewSource(seed))
	for k, rows := range markSizes {
		mk := &marks{rows: rows, pucks: map[int]*puck{}}
		widest := 0
		for i, sec := range sections {
			if art := markFor(sec.heading, rows); art != nil {
				p := &puck{art: art, w: artWidth(art)}
				widest = max(widest, p.w)
				mk.pucks[i] = p
			}
		}
		if len(mk.pucks) == 0 {
			return nil
		}
		mk.colW = widest + 2
		if mk.colW*100 <= width*32 || k == len(markSizes)-1 {
			for i := range sections { // in order, so a seed always gives the same start
				if p := mk.pucks[i]; p != nil {
					p.x = rng.Float64() * float64(mk.colW-p.w)
					p.vx = markDrift
					if rng.Intn(2) == 0 {
						p.vx = -markDrift
					}
				}
			}
			return mk
		}
	}
	return nil
}

func (mk *marks) step(dt float64) {
	if mk == nil {
		return
	}
	for _, p := range mk.pucks {
		slack := float64(mk.colW - p.w)
		if slack <= 0 {
			p.x = 0
			continue
		}
		p.x += p.vx * dt
		if p.x < 0 || p.x > slack {
			p.x = math.Max(0, math.Min(slack, p.x))
			p.vx = -p.vx
		}
	}
}

// lines is a project's mark where it has drifted to, or nil if it has none.
func (mk *marks) lines(section int) []string {
	if mk == nil || mk.pucks[section] == nil {
		return nil
	}
	p := mk.pucks[section]
	pad := strings.Repeat(" ", int(math.Round(p.x)))
	out := make([]string, len(p.art))
	for i, l := range p.art {
		out[i] = pad + l
	}
	return out
}

// ── small shared pieces ──────────────────────────────────────────────────

func shortName(heading string) string { return strings.SplitN(heading, " · ", 2)[0] }

// chip is a label on its project's colour: the chosen entry, a page's title.
func chip(text string, colour int) string {
	return bg(colour) + fg(colWhite) + sgrBold + " " + text + " " + sgrReset
}

// chipRow is a full-width coloured row: the focused link.
func chipRow(text string, colour, width int) string {
	return bg(colour) + fg(colWhite) + sgrBold + padTo(clip(text, width), width) + sgrReset
}

// tag is a list entry's number: a coloured bar beside text in the terminal's
// own colour (the bar is a mark, so 3:1 is enough; the number stays readable).
func tag(num string, colour int) string {
	return fg(colour) + "▌" + sgrReset + sgrBold + num + sgrReset
}
