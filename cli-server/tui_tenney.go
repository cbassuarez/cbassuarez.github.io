package main

// Tenney's scale library, here: the packs in github.com/stagedevices/tenney-scales,
// each scale's own Scala file for its name and pitches, and Tenney's own
// reading of each pitch as a ratio with its prime factors. A scale shows its
// degrees (cents, ratio, Hz at its root) and where each sits on the 3·5 plane
// of the lattice, octaves folded.

import (
	"encoding/json"
	"fmt"
	"math"
	"path"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const tenneyRaw = "https://raw.githubusercontent.com/stagedevices/tenney-scales/main/"

type tenneyIndex struct {
	Packs []struct {
		Slug        string `json:"slug"`
		Title       string `json:"title"`
		Description string `json:"description"`
		License     string `json:"license"`
		Scales      []struct {
			Files struct {
				Tenney string `json:"tenney"`
				Scl    string `json:"scl"`
			} `json:"files"`
		} `json:"scales"`
	} `json:"packs"`
}

type tenneyRef struct {
	P      int64          `json:"p"`
	Q      int64          `json:"q"`
	Octave int            `json:"octave"`
	Monzo  map[string]int `json:"monzo"`
}

type tenneyDegree struct {
	pitch string  // as the Scala file writes it
	cents float64 // from the Scala file
	ratio string  // Tenney's ratio
	monzo map[int]int
}

type tenneyScale struct {
	name       string
	rootHz     float64
	primeLimit int
	degrees    []tenneyDegree
	sel        int
}

func init() {
	tools["tenney/scales"] = openTenney
	toolFrames["lattice"] = latticeFrame
	keyHandlers["lattice"] = latticeKey
}

func tenneyGet(p string) ([]byte, error) { return githubGet(tenneyRaw+p, 6*time.Hour, 2<<20) }

func openTenney(m *tuiModel) {
	base := m.sub("list", "Tenney · the scale library")
	m.async(base.title, func() (*screen, string) {
		body, err := tenneyGet("INDEX.json")
		if err != nil {
			return nil, sourceErr(err)
		}
		var idx tenneyIndex
		if json.Unmarshal(body, &idx) != nil {
			return nil, tuiText.Unreachable
		}
		base.head = []gemBlock{{kind: "text", text: tuiText.TenneyHead}}
		for _, p := range idx.Packs {
			p := p
			base.items = append(base.items, listItem{key: "▸", label: p.Title, note: fmt.Sprintf("%d scale%s", len(p.Scales), plural(len(p.Scales))),
				detail: clip(p.Description, 220) + " (" + p.License + ")",
				enter: func(m *tuiModel) {
					list := m.sub("list", p.Title)
					m.async(p.Title, func() (*screen, string) {
						type named struct {
							name, scl, tenney string
							notes             int
						}
						found := make([]named, len(p.Scales))
						var wg sync.WaitGroup
						turn := make(chan struct{}, 8)
						for i, sc := range p.Scales {
							wg.Add(1)
							go func(i int, scl, ten string) {
								defer wg.Done()
								turn <- struct{}{}
								defer func() { <-turn }()
								name, pitches := path.Base(path.Dir(scl)), []string(nil)
								if b, err := tenneyGet(scl); err == nil {
									name, pitches = parseScala(string(b))
								}
								found[i] = named{name, scl, ten, len(pitches)}
							}(i, sc.Files.Scl, sc.Files.Tenney)
						}
						wg.Wait()
						sort.SliceStable(found, func(a, b int) bool { return strings.ToLower(found[a].name) < strings.ToLower(found[b].name) })
						for _, f := range found {
							f := f
							list.items = append(list.items, listItem{key: "·", label: f.name, note: fmt.Sprintf("%d pitches", f.notes),
								detail: tuiText.TenneyScaleDetail,
								enter: func(m *tuiModel) {
									sc := m.sub("lattice", f.name)
									m.async(f.name, func() (*screen, string) {
										scale, err := loadTenneyScale(f.name, f.scl, f.tenney)
										if err != nil {
											return nil, sourceErr(err)
										}
										sc.tool = scale
										return sc, ""
									})
								}})
						}
						return list, ""
					})
				}})
		}
		return base, ""
	})
}

// parseScala reads a Scala .scl: the description line, then the pitches.
func parseScala(text string) (string, []string) {
	var lines []string
	for _, l := range strings.Split(strings.ReplaceAll(text, "\r", ""), "\n") {
		if strings.HasPrefix(strings.TrimSpace(l), "!") {
			continue
		}
		lines = append(lines, strings.TrimSpace(l))
	}
	if len(lines) < 2 {
		return "", nil
	}
	name := lines[0]
	n, _ := strconv.Atoi(strings.Fields(lines[1] + " 0")[0])
	var pitches []string
	for _, l := range lines[2:] {
		if f := strings.Fields(l); len(f) > 0 && len(pitches) < n {
			pitches = append(pitches, f[0])
		}
	}
	return name, pitches
}

func scalaCents(p string) float64 {
	if strings.Contains(p, ".") {
		c, _ := strconv.ParseFloat(p, 64)
		return c
	}
	num, den := p, "1"
	if i := strings.Index(p, "/"); i >= 0 {
		num, den = p[:i], p[i+1:]
	}
	a, _ := strconv.ParseFloat(num, 64)
	b, _ := strconv.ParseFloat(den, 64)
	if a <= 0 || b <= 0 {
		return 0
	}
	return 1200 * math.Log2(a/b)
}

// loadTenneyScale pairs the Scala pitches with Tenney's ratios for them.
func loadTenneyScale(name, sclPath, tenneyPath string) (*tenneyScale, error) {
	sclBody, err := tenneyGet(sclPath)
	if err != nil {
		return nil, err
	}
	tBody, err := tenneyGet(tenneyPath)
	if err != nil {
		return nil, err
	}
	var t struct {
		RootHz     float64     `json:"rootHz"`
		PrimeLimit int         `json:"primeLimit"`
		Refs       []tenneyRef `json:"refs"`
	}
	if err := json.Unmarshal(tBody, &t); err != nil {
		return nil, err
	}
	_, pitches := parseScala(string(sclBody))
	s := &tenneyScale{name: name, rootHz: t.RootHz, primeLimit: t.PrimeLimit}
	refs := t.Refs
	for i, p := range pitches {
		d := tenneyDegree{pitch: p, cents: scalaCents(p), monzo: map[int]int{}}
		switch {
		case i == 0 && (p == "1/1" || p == "0.0" || p == "0.00000"):
			d.ratio = "1/1"
		case i == len(pitches)-1 && (p == "2/1" || strings.HasPrefix(p, "1200.")):
			d.ratio, d.monzo[2] = "2/1", 1
		case len(refs) > 0:
			r := refs[0]
			refs = refs[1:]
			d.ratio = fmt.Sprintf("%d/%d", r.P, r.Q)
			if r.Octave != 0 {
				d.ratio += fmt.Sprintf(" ·2^%d", r.Octave)
			}
			for k, v := range r.Monzo {
				if prime, err := strconv.Atoi(k); err == nil {
					d.monzo[prime] = v
				}
			}
		}
		s.degrees = append(s.degrees, d)
	}
	if len(s.degrees) == 0 {
		return nil, fmt.Errorf("no pitches")
	}
	return s, nil
}

func latticeKey(m *tuiModel, s *screen, key string) bool {
	t, ok := s.tool.(*tenneyScale)
	if !ok {
		return false
	}
	switch {
	case isUp(key):
		if t.sel > 0 {
			t.sel--
		}
	case isDown(key):
		if t.sel < len(t.degrees)-1 {
			t.sel++
		}
	case isBack(key) || isLeft(key):
		m.pop()
	default:
		return false
	}
	return true
}

var superscript = map[rune]rune{'0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻'}

func sup(n int) string {
	var b strings.Builder
	for _, r := range strconv.Itoa(n) {
		b.WriteRune(superscript[r])
	}
	return b.String()
}

// factors writes a prime vector without the 2s, e.g. 3⁻⁵·5.
func factors(monzo map[int]int) string {
	var primes []int
	for p, e := range monzo {
		if p != 2 && e != 0 {
			primes = append(primes, p)
		}
	}
	sort.Ints(primes)
	var parts []string
	for _, p := range primes {
		if e := monzo[p]; e == 1 {
			parts = append(parts, strconv.Itoa(p))
		} else {
			parts = append(parts, strconv.Itoa(p)+sup(e))
		}
	}
	if len(parts) == 0 {
		return "1"
	}
	return strings.Join(parts, "·")
}

func onPlane(monzo map[int]int) bool {
	for p, e := range monzo {
		if p != 2 && p != 3 && p != 5 && e != 0 {
			return false
		}
	}
	return true
}

func latticeFrame(m *tuiModel, s *screen) ([]string, string, string) {
	t := s.tool.(*tenneyScale)
	cw := m.contentW()
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	out = append(out, clip(fmt.Sprintf(tuiText.TenneyFacts, len(t.degrees), t.rootHz, t.primeLimit), cw), "")

	// The lattice: x is the power of 3, y the power of 5, octaves folded.
	minX, maxX, minY, maxY := 0, 0, 0, 0
	for _, d := range t.degrees {
		if onPlane(d.monzo) {
			minX, maxX = min(minX, d.monzo[3]), max(maxX, d.monzo[3])
			minY, maxY = min(minY, d.monzo[5]), max(maxY, d.monzo[5])
		}
	}
	cell := 4
	for cell > 2 && (maxX-minX+1)*cell > cw {
		cell--
	}
	var grid []string
	if (maxX-minX+1)*cell <= cw {
		for y := maxY; y >= minY; y-- {
			var b strings.Builder
			for x := minX; x <= maxX; x++ {
				label, here := "·", -1
				for i, d := range t.degrees {
					if onPlane(d.monzo) && d.monzo[3] == x && d.monzo[5] == y {
						label, here = strconv.Itoa(i+1), i
						if i == t.sel {
							break
						}
					}
				}
				switch {
				case here == t.sel:
					b.WriteString(bg(s.accent) + fg(colWhite) + sgrBold + padTo(label, cell) + sgrReset)
				case here >= 0:
					b.WriteString(sgrBold + padTo(label, cell) + sgrReset)
				default:
					b.WriteString(fg(colMuted) + padTo(label, cell) + sgrReset)
				}
			}
			grid = append(grid, b.String())
		}
		grid = append(grid, clip(tuiText.TenneyAxes, cw))
		var off []string
		for i, d := range t.degrees {
			if !onPlane(d.monzo) {
				off = append(off, strconv.Itoa(i+1))
			}
		}
		if len(off) > 0 {
			grid = append(grid, clip(tuiText.TenneyOffPlane+strings.Join(off, " "), cw))
		}
	}

	// The degrees, scrolled to keep the chosen one in view.
	room := m.bodyRows() - len(out) - len(grid) - 1
	if room < 3 {
		grid, room = nil, m.bodyRows()-len(out)
	}
	start := 0
	if t.sel >= room {
		start = t.sel - room + 1
	}
	for i := start; i < len(t.degrees) && i < start+room; i++ {
		d := t.degrees[i]
		hz := t.rootHz * math.Pow(2, d.cents/1200)
		row := fmt.Sprintf("%2d  %8.2f¢  %-9s %s", i+1, d.cents, d.ratio, factors(d.monzo))
		if cw >= 64 { // room for the frequency too
			row = fmt.Sprintf("%2d  %8.2f¢  %-9s %8.2f Hz  %s", i+1, d.cents, d.ratio, hz, factors(d.monzo))
		}
		if i == t.sel {
			out = append(out, chipRow(row, s.accent, cw))
		} else {
			out = append(out, clip(row, cw))
		}
	}
	if len(grid) > 0 {
		out = append(out, "")
		out = append(out, grid...)
	}
	return out, tuiText.LatticeKeys, fmt.Sprintf("%d/%d", t.sel+1, len(t.degrees))
}
