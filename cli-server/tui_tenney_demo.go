package main

// The small SSH instrument uses Tenney's actual ratio math and tone engine,
// ported in ./tenney. SSH owns the controls; an ordinary browser supplies the
// local audio device through a private, temporary sound connection.

import (
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/cbassuarez/cbassuarez.github.io/cli-server/tenney"
)

type tenneyDemo struct {
	x, y, octave int
	listeners    int
	lastPlay     time.Time
}

func init() {
	tools["tenney"] = openTenneyDemo
	tools["tenney/configure"] = openTenneySoundConfig
	toolFrames["tenney-demo"] = tenneyDemoFrame
	keyHandlers["tenney-demo"] = tenneyDemoKey
	toolTicks["tenney-demo"] = func(m *tuiModel, s *screen, _ float64) bool {
		d := s.tool.(*tenneyDemo)
		n := 0
		if m.tenneyRoom != nil {
			n = m.tenneyRoom.Listeners()
		}
		changed := n != d.listeners
		d.listeners = n
		return changed
	}
}

func openTenneyDemo(m *tuiModel) {
	s := m.sub("tenney-demo", "Tenney · play the lattice")
	s.tool = &tenneyDemo{}
	m.push(s)
}

// Only the explicit configuration action creates a browser sound link.
// Entering the Tenney object or instrument has no browser side effects.
func openTenneySoundConfig(m *tuiModel) {
	if !m.browserOpener {
		m.status = "direct browser opening requires the portfolio launcher: cbassuarez.com/access"
		return
	}
	if m.c == nil || m.c.tenneySound == nil {
		m.status = "sound is unavailable on this server."
		return
	}
	if m.tenneyRoom != nil && m.tenneyRoom.Ended() {
		m.tenneyRoom = nil
	}
	if m.tenneyRoom == nil && m.c != nil && m.c.tenneySound != nil {
		room, err := m.c.tenneySound.NewRoom()
		if err != nil {
			m.status = "sound is busy; return and try again."
			return
		}
		m.tenneyRoom = room
	}
	m.intent = &tuiIntent{kind: "open-browser", text: m.tenneyRoom.URL()}
	m.status = "opening sound in your default browser; enable sound there, then return."
}

func (d *tenneyDemo) ratio() tenney.Ratio {
	r, _ := tenney.LatticeRatio(d.x, d.y)
	return r
}

func (d *tenneyDemo) root() float64 { return 220 * math.Pow(2, float64(d.octave)) }

func (d *tenneyDemo) play(m *tuiModel, mode string) {
	if m.tenneyRoom == nil || m.tenneyRoom.Listeners() == 0 {
		m.status = "s configure sound · enable sound in the browser when it opens."
		return
	}
	now := time.Now()
	if now.Sub(d.lastPlay) < 100*time.Millisecond {
		return
	}
	d.lastPlay = now
	freq := d.ratio().Frequency(d.root(), 0)
	freqs, duration := []float64{freq}, 0.7
	switch mode {
	case "interval":
		freqs, duration = []float64{d.root(), freq}, 1.2
	case "compare":
		et := d.root() * math.Pow(2, math.Round(12*math.Log2(freq/d.root()))/12)
		freqs, duration = []float64{freq, et}, 1.5
	}
	wav, err := tenney.Render(freqs, duration)
	if err != nil || !m.tenneyRoom.Play(wav) {
		m.status = "sound disconnected; reopen the listen link."
		return
	}
	switch mode {
	case "interval":
		m.status = "playing root + " + d.ratio().String()
	case "compare":
		m.status = "playing just + nearest equal-tempered pitch; listen for beating."
	default:
		m.status = "playing " + d.ratio().String()
	}
}

func tenneyDemoKey(m *tuiModel, s *screen, key string) bool {
	d := s.tool.(*tenneyDemo)
	switch {
	case isBack(key):
		m.pop()
	case isLeft(key):
		d.x = max(-2, d.x-1)
		d.play(m, "note")
	case isRight(key):
		d.x = min(2, d.x+1)
		d.play(m, "note")
	case isUp(key):
		d.y = min(1, d.y+1)
		d.play(m, "note")
	case isDown(key):
		d.y = max(-1, d.y-1)
		d.play(m, "note")
	case key == " " || isEnter(key):
		d.play(m, "note")
	case key == "c":
		d.play(m, "interval")
	case key == "e":
		d.play(m, "compare")
	case key == "+" || key == "=":
		d.octave = min(1, d.octave+1)
		d.play(m, "note")
	case key == "-":
		d.octave = max(-1, d.octave-1)
		d.play(m, "note")
	case key == "r":
		d.x, d.y, d.octave = 0, 0, 0
		d.play(m, "note")
	case key == "s" || key == "l":
		openTenneySoundConfig(m)
	default:
		return false
	}
	return true
}

func tenneyDemoFrame(m *tuiModel, s *screen) ([]string, string, string) {
	d := s.tool.(*tenneyDemo)
	cw := m.contentW()
	ratio := d.ratio()
	freq := ratio.Frequency(d.root(), 0)
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	out = append(out, clip("s configure sound", cw))
	if m.tenneyRoom != nil {
		if m.tenneyRoom.Listeners() > 0 {
			out = append(out, clip("sound connected · play in this terminal", cw))
		} else {
			out = append(out, clip("sound off · s to configure", cw))
		}
	} else {
		out = append(out, clip("sound not configured", cw))
	}
	out = append(out, "", clip(fmt.Sprintf("%s   %.2f Hz   root %.0f Hz", ratio.String(), freq, d.root()), cw))
	if m.bodyRows() > 8 {
		out = append(out, clip(fmt.Sprintf("%+.2f cents from nearest 12-ET pitch", tenney.CentsFromET(freq, d.root())), cw))
	}
	if cw >= 42 && m.bodyRows() >= 13 {
		out = append(out, "")
		for y := 1; y >= -1; y-- {
			var row strings.Builder
			for x := -2; x <= 2; x++ {
				r, _ := tenney.LatticeRatio(x, y)
				cell := padTo(r.String(), 8)
				if x == d.x && y == d.y {
					cell = bg(s.accent) + fg(colWhite) + cell + sgrReset
				}
				row.WriteString(cell)
			}
			out = append(out, row.String())
		}
		out = append(out, clip("left/right ×3 · up/down ×5 · octaves folded", cw))
	}
	if m.bodyRows() > len(out)+2 {
		out = append(out, "", clip("space note · c root+note · e just vs 12-ET", cw))
	}
	if m.bodyRows() > len(out)+1 {
		out = append(out, clip("try ↑ for 5/4, then e: hear the beating.", cw))
	}
	return out, "s configure sound · arrows play · space repeat · c interval · e compare · +/- octave · esc back · q leave", ratio.String()
}
