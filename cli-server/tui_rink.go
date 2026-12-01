package main

// The rink: each project's mark is a puck on an air-hockey table at the top
// of the portfolio. Marks come from marks/*.txt, made by scripts/tui-marks.py
// from each project's own logo or wordmark, each with its own ASCII dither.
// Choosing a project strikes its puck; pucks glide, bounce off the walls and
// collide, heavier marks pushing lighter ones.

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

type puck struct {
	section int
	art     []string
	w, h    int
	x, y    float64 // columns, rows
	vx, vy  float64 // columns per second, rows per second (a row is two columns tall)
}

type rink struct {
	w, h   int // inside the walls
	pucks  []*puck
	cruise float64
	rng    *rand.Rand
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

// newRink fits the marks to a w×h table: the largest size that leaves the
// pucks room to move (under 30% of the table, each at most half its height).
// If even the smallest marks would crowd it, there's no rink: just the list.
func newRink(sections []gemSection, w, h int, seed int64) *rink {
	if w < 20 || h < 3 {
		return nil
	}
	r := &rink{w: w, h: h, rng: rand.New(rand.NewSource(seed))}
	r.cruise = math.Max(5, math.Min(12, float64(w)/7))
	for idx, rows := range markSizes {
		var pucks []*puck
		smallest := idx == len(markSizes)-1
		// Each puck at most half the table's height, or just shorter at the smallest size.
		area, fits := 0, rows*2 <= h || smallest && rows < h
		for i, sec := range sections {
			art := markFor(sec.heading, rows)
			if art == nil {
				continue
			}
			p := &puck{section: i, art: art, w: artWidth(art), h: len(art)}
			fits = fits && p.w <= w/2
			area += p.w * p.h
			pucks = append(pucks, p)
		}
		crowd := 0.3
		if smallest {
			crowd = 0.4
		}
		if fits && float64(area) <= crowd*float64(w*h) {
			r.pucks = pucks
			break
		}
	}
	if len(r.pucks) == 0 {
		return nil
	}
	r.place()
	return r
}

// place scatters the pucks without overlap, each gliding in its own direction.
func (r *rink) place() {
	for i, p := range r.pucks {
		ok := false
		for try := 0; try < 400 && !ok; try++ {
			p.x = r.rng.Float64() * math.Max(0, float64(r.w-p.w))
			p.y = r.rng.Float64() * math.Max(0, float64(r.h-p.h))
			ok = true
			for _, q := range r.pucks[:i] {
				if overlap(p, q) {
					ok = false
					break
				}
			}
		}
		if !ok { // crowded: pack along shelves instead
			r.shelve(i)
		}
		r.launch(p, r.cruise)
	}
}

// shelve packs pucks 0..i left to right, row by row.
func (r *rink) shelve(i int) {
	x, y, shelf := 0, 0, 0
	for _, p := range r.pucks[:i+1] {
		if x+p.w > r.w {
			x, y, shelf = 0, y+shelf, 0
		}
		p.x, p.y = float64(x), float64(min(y, r.h-p.h))
		x += p.w + 2
		shelf = max(shelf, p.h)
	}
}

func (r *rink) launch(p *puck, speed float64) {
	a := r.rng.Float64() * 2 * math.Pi
	p.vx, p.vy = speed*math.Cos(a), speed*math.Sin(a)/2
}

// strike hits a project's puck, the way choosing it in the list does.
func (r *rink) strike(section int) {
	if r == nil {
		return
	}
	for _, p := range r.pucks {
		if p.section == section {
			r.launch(p, r.cruise*3.2)
		}
	}
}

// boxes are one column wider than the art, so marks never touch.
func overlap(a, b *puck) bool {
	return a.x < b.x+float64(b.w)+1 && b.x < a.x+float64(a.w)+1 && a.y < b.y+float64(b.h) && b.y < a.y+float64(a.h)
}

func (r *rink) step(dt float64) {
	if r == nil || dt <= 0 {
		return
	}
	const sub = 4
	h := dt / sub
	for n := 0; n < sub; n++ {
		for _, p := range r.pucks {
			p.x += p.vx * h
			p.y += p.vy * h
			r.wall(p, true)
		}
		// Collisions and walls push back on each other; settle them together.
		for pass := 0; pass < 6; pass++ {
			clear := true
			for i, a := range r.pucks {
				for _, b := range r.pucks[i+1:] {
					if overlap(a, b) {
						collide(a, b)
						clear = false
					}
				}
			}
			for _, p := range r.pucks {
				r.wall(p, false)
			}
			if clear {
				break
			}
		}
	}
	// Air hockey: almost no friction. A struck puck eases back to cruising speed.
	k := math.Exp(-dt / 1.2)
	for _, p := range r.pucks {
		speed := math.Hypot(p.vx, 2*p.vy)
		if speed < 0.01 {
			r.launch(p, r.cruise)
			continue
		}
		want := r.cruise + (speed-r.cruise)*k
		p.vx, p.vy = p.vx*want/speed, p.vy*want/speed
	}
}

// wall keeps a puck on the table; a puck that hit it bounces.
func (r *rink) wall(p *puck, bounce bool) {
	if maxX := float64(r.w - p.w); p.x < 0 || p.x > maxX {
		if bounce && (p.x < 0) == (p.vx < 0) {
			p.vx = -p.vx
		}
		p.x = math.Max(0, math.Min(maxX, p.x))
	}
	if maxY := float64(r.h - p.h); p.y < 0 || p.y > maxY {
		if bounce && (p.y < 0) == (p.vy < 0) {
			p.vy = -p.vy
		}
		p.y = math.Max(0, math.Min(maxY, p.y))
	}
}

// collide separates two pucks along the shallower overlap and trades momentum
// along that axis, by mass (a mark's area): an elastic hit.
func collide(a, b *puck) {
	ox := math.Min(a.x+float64(a.w)+1, b.x+float64(b.w)+1) - math.Max(a.x, b.x)
	oy := math.Min(a.y+float64(a.h), b.y+float64(b.h)) - math.Max(a.y, b.y)
	ma, mb := float64(a.w*a.h), float64(b.w*b.h)
	elastic := func(va, vb float64) (float64, float64) {
		return ((ma-mb)*va + 2*mb*vb) / (ma + mb), ((mb-ma)*vb + 2*ma*va) / (ma + mb)
	}
	if ox < 2*oy { // a row is two columns tall
		dir := 1.0
		if a.x+float64(a.w)/2 > b.x+float64(b.w)/2 {
			dir = -1
		}
		a.x -= dir * ox / 2
		b.x += dir * ox / 2
		if (b.vx-a.vx)*dir < 0 {
			a.vx, b.vx = elastic(a.vx, b.vx)
		}
	} else {
		dir := 1.0
		if a.y+float64(a.h)/2 > b.y+float64(b.h)/2 {
			dir = -1
		}
		a.y -= dir * oy / 2
		b.y += dir * oy / 2
		if (b.vy-a.vy)*dir < 0 {
			a.vy, b.vy = elastic(a.vy, b.vy)
		}
	}
}

type rinkCell struct {
	ch     byte
	colour int
	chip   bool
}

// lines draws the table, walls included, width w+2 and height h+2. The chosen
// project's puck is drawn as a chip, like its row in the list.
func (r *rink) lines(sel int, title string) []string {
	grid := make([][]rinkCell, r.h)
	for y := range grid {
		grid[y] = make([]rinkCell, r.w)
	}
	for _, p := range r.pucks {
		px, py := int(math.Round(p.x)), int(math.Round(p.y))
		for dy, row := range p.art {
			for dx := 0; dx < p.w; dx++ {
				x, y := px+dx, py+dy
				if x < 0 || x >= r.w || y < 0 || y >= r.h {
					continue
				}
				ch := byte(' ')
				if dx < len(row) {
					ch = row[dx]
				}
				if p.section == sel {
					grid[y][x] = rinkCell{ch: ch, colour: accentFor(p.section), chip: true}
				} else if ch != ' ' {
					grid[y][x] = rinkCell{ch: ch, colour: accentFor(p.section)}
				}
			}
		}
	}
	wall := fg(colMuted)
	top := wall + "╭─" + sgrReset
	label := ""
	if title != "" && r.w > len([]rune(title))+6 {
		label = " " + sgrBold + title + sgrReset + " "
	}
	top += label + wall + strings.Repeat("─", r.w-1-visibleWidth(label)) + "╮" + sgrReset
	out := []string{top}
	for _, row := range grid {
		var b strings.Builder
		b.WriteString(wall + "│" + sgrReset)
		cur := rinkCell{ch: 0, colour: -1}
		for _, c := range row {
			if c.ch == 0 {
				c.ch = ' '
			}
			style := c.colour != cur.colour || c.chip != cur.chip
			if style {
				b.WriteString(sgrReset)
				if c.chip {
					b.WriteString(bg(c.colour) + fg(colWhite) + sgrBold)
				} else if c.ch != ' ' {
					b.WriteString(fg(c.colour))
				}
				cur = c
			}
			b.WriteByte(c.ch)
		}
		b.WriteString(sgrReset + wall + "│" + sgrReset)
		out = append(out, b.String())
	}
	return append(out, wall+"╰"+strings.Repeat("─", r.w)+"╯"+sgrReset)
}

// ── small shared pieces ──────────────────────────────────────────────────

func shortName(heading string) string { return strings.SplitN(heading, " · ", 2)[0] }

// chipRow is a full-width coloured row: a chosen entry, a focused link, a title.
func chipRow(text string, colour, width int) string {
	return bg(colour) + fg(colWhite) + sgrBold + padTo(clip(text, width), width) + sgrReset
}

// tag is a list entry's number: a coloured bar beside text in the terminal's
// own colour (the bar is a mark, so 3:1 is enough; the number stays readable).
func tag(num string, colour int) string {
	return fg(colour) + "▌" + sgrReset + sgrBold + num + sgrReset
}
