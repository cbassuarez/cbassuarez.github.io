package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"os"
	"strings"
	"testing"
	"time"
)

func ask(text string) continuoRequest {
	return continuoRequest{Text: text, Key: "C", Meter: "4/4", Rounds: 2, Instrument: "harpsichord", Seed: 5}
}

func TestContinuoReadsABassAsThePageDoes(t *testing.T) {
	p, err := planContinuo(ask("C G a:6 F"), continuoMost)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(p.Config), `"text":"C3*1 G2*1 A2:6*1 F2*1"`) || p.Count != 4 || p.Rounds != 2 {
		t.Fatalf("got %s", p.Config)
	}
	if name, fig := p.label(6); name != "A2" || fig != "6" {
		t.Fatalf("the seventh bass note is A2:6 again, got %s %s", name, fig)
	}
	if n := len(continuoBasses()); n < 30 {
		t.Fatalf("want the page's ready-made basses, got %d", n)
	}
	for _, b := range continuoBasses() {
		r := ask("")
		r.Preset = b.Name
		if _, err := planContinuo(r, continuoMost); err != nil {
			t.Errorf("%s: %v", b.Name, err)
		}
	}
	for text, want := range map[string]string{"C H": "“H”", "C1": "outside the bass", "r C": "Begin with a note", "": "at least one", strings.Repeat("C ", 97): "96"} {
		if _, err := planContinuo(ask(text), continuoMost); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%.12q: want an error with %q, got %v", text, want, err)
		}
	}
}

func TestContinuoArguments(t *testing.T) {
	r, _, _, err := parseContinuoArgs([]string{"--key", "Gm", "G2", "|", "D3:#", "--organ", "--rounds=3", "--seed", "9", "--browser-opener"})
	if err != nil || r.Key != "Gm" || r.Text != "G2 | D3:#" || r.Instrument != "organ" || r.Rounds != 3 || r.Seed != 9 {
		t.Fatalf("%+v %v", r, err)
	}
	if r, _, _, _ := parseContinuoArgs([]string{"C3"}); r.Instrument != "organ" {
		t.Fatal("the organ is the default")
	}
	if r, _, _, _ := parseContinuoArgs([]string{"C3", "--harpsichord"}); r.Instrument != "harpsichord" {
		t.Fatal("--harpsichord must choose the harpsichord")
	}
	for _, bad := range [][]string{{"--rounds", "99"}, {"--key"}, {"--nope", "1"}, {"--seed", "x"}} {
		if _, _, _, err := parseContinuoArgs(bad); err == nil {
			t.Errorf("%v must be refused", bad)
		}
	}
	var out, words bytes.Buffer
	writeContinuo(context.Background(), &out, &words, nil)
	if !strings.Contains(out.String(), "mpv -") {
		t.Fatal("no arguments must explain the command")
	}
	if !browserOpenerCommand([]string{"continuonet", "--browser-opener"}) || browserOpenerCommand([]string{"continuonet", "C3"}) || browserOpenerCommand([]string{"tenney", "x", "--browser-opener"}) {
		t.Fatal("only an explicit launcher may open a browser")
	}
}

// A made-up reading, so that the drawing is tested without the player.
func stageFor(t *testing.T, w, h int) *tuiModel {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, w, h)
	hub := newTenneySoundHub("https://cbassuarez-cli.fly.dev", "local")
	t.Cleanup(hub.Close)
	m.c = &Content{tenneySound: hub}
	openContinuo(m)
	plan, err := planContinuo(ask("C3 G2:6"), continuoMost)
	if err != nil {
		t.Fatal(err)
	}
	r := &continuoReading{Length: 14, Bass: []float64{0, 3, 6, 9}}
	for i, b := range r.Bass {
		r.Notes = append(r.Notes, []float64{float64(48 - 5*(i%2)), b, b + 2.9, 0}, []float64{64, b, b + 1, 0}, []float64{67, b + .5, b + 2, 0})
	}
	st := &continuoStage{desk: m.top().tool.(*continuoDesk), request: ask("C3 G2:6"), plan: plan, reading: r, wav: continuoSilence}
	st.low, st.high = continuoRange(r)
	s := m.sub("continuonet", "ContinuoNet · your bass")
	s.tool = st
	m.push(s)
	return m
}

func TestContinuoScreensFit(t *testing.T) {
	for _, size := range [][2]int{{24, 10}, {60, 20}, {80, 24}, {120, 40}, {200, 60}} {
		m := stageFor(t, size[0], size[1])
		check := func(where string) {
			lines := m.frame()
			if len(lines) > max(10, size[1]) {
				t.Errorf("%s at %v: %d rows", where, size, len(lines))
			}
			for _, l := range lines {
				if visibleWidth(l) > max(24, size[0]) {
					t.Errorf("%s at %v: a line of %d: %q", where, size, visibleWidth(l), l)
				}
			}
		}
		check("performance")
		m.handle(" ")
		continuoStageTick(m, m.top(), 1)
		check("playing")
		m.handle(" ")
		m.handle("s")
		check("sound link")
		m.pop()
		check("choices")
		w := m.sub("continuonet-write", "ContinuoNet · write a bass")
		w.tool = m.top().tool
		m.push(w)
		for _, k := range strings.Split("C3 G2:6*2 F2", "") {
			m.handle(k)
		}
		check("writing")
		if got := w.tool.(*continuoDesk).own; got != "C3 G2:6*2 F2" {
			t.Fatalf("typed %q", got)
		}
	}
}

func TestContinuoStageShowsBassAndTurnsPages(t *testing.T) {
	m := stageFor(t, 80, 30)
	st := m.top().tool.(*continuoStage)
	if text := ansiSeq.ReplaceAllString(strings.Join(m.frame(), "\n"), ""); !strings.Contains(text, "C3") || !strings.Contains(text, "G2") || !strings.Contains(text, "▀") && !strings.Contains(text, "▄") {
		t.Fatalf("no keys or bass drawn:\n%s", text)
	}
	m.handle("\x1b[C")
	if st.pos == 0 {
		t.Fatal("right must turn the page")
	}
	m.handle("\x1b[D")
	if st.pos != 0 {
		t.Fatal("left must turn back")
	}
	m.handle(" ")
	if !st.playing || st.sounding {
		t.Fatal("without a tab it plays silently")
	}
	for i := 0; i < 20; i++ {
		continuoStageTick(m, m.top(), 1)
	}
	if st.playing {
		t.Fatal("it must stop at the end")
	}
	m.handle("q")
	if !m.quit {
		t.Fatal("q leaves")
	}
}

// With CONTINUONET_HOME set (see continuonet/prepare.py), the real player performs.
func TestContinuoPerforms(t *testing.T) {
	if os.Getenv("CONTINUONET_HOME") == "" {
		t.Skip("set CONTINUONET_HOME to test the player itself")
	}
	for _, instrument := range []string{"harpsichord", "organ"} {
		r := ask("C3 G2 A2:6 F2")
		r.Instrument = instrument
		p, err := planContinuo(r, continuoMost)
		if err != nil {
			t.Fatal(err)
		}
		reading, wav, err := performContinuo(context.Background(), p, 22050, nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(reading.Notes) < 16 || len(reading.Bass) != 8 || len(wav) > tenneySoundMaxWAV {
			t.Fatalf("%d keys, %d bass notes, %d bytes", len(reading.Notes), len(reading.Bass), len(wav))
		}
		var most int16
		for i := 44; i+1 < len(wav); i += 2 {
			most = max(most, int16(binary.LittleEndian.Uint16(wav[i:])))
		}
		if most < 8000 {
			t.Fatalf("%s is nearly silent", instrument)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(80*time.Millisecond, cancel)
	p, _ := planContinuo(ask("C3 G2 A2:6 F2"), continuoMost)
	began := time.Now()
	if _, _, err := performContinuo(ctx, p, 22050, nil); err == nil || time.Since(began) > 3*time.Second {
		t.Fatal("leaving must stop the player")
	}
}
