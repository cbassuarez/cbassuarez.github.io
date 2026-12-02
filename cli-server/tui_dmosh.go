package main

// dmosh, run here: dmosh's own engine (dmosh-core, through dmosh-cli) moshes a
// clip made by one of ffmpeg's built-in sources, and the result plays in the
// terminal. The settings are menu rows changed with ←→; "mosh it" runs.
// One mosh runs at a time on the server; results are kept by their settings.

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var dmoshClips = []struct{ name, src, detail string }{
	{"Mandelbrot zoom", "mandelbrot=s=320x180:rate=24", "ffmpeg's built-in Mandelbrot source, zooming in."},
	{"test card", "testsrc2=s=320x180:rate=24", "ffmpeg's moving test pattern."},
	{"Game of Life", "life=s=320x180:rate=24:ratio=0.12:mold=12:life_color=#37f5a5:death_color=#ff5135", "Conway's Life from ffmpeg's life source, in dmosh's own red and green."},
	{"gradients", "gradients=s=320x180:rate=24:speed=0.03", "ffmpeg's drifting gradients."},
}

// The effects, in dmosh-core's words (crates/dmosh-core/src/ops.rs).
var dmoshEffects = []struct{ name, id, detail string }{
	{"bloom", "bloom", "Duplicates every predicted frame so its motion re-applies: the continuous melt."},
	{"bloom burst", "bloomBurst", "Repeats the single strongest-motion frame many times."},
	{"stutter", "stutter", "Periodically repeats predicted frames."},
	{"shuffle", "shuffle", "Drops the keyframes inside the clip, then shuffles predicted frames in blocks."},
	{"sort", "sort", "Drops the keyframes inside the clip, then orders predicted frames by motion."},
	{"reverse", "reverse", "Drops the keyframes inside the clip, then reverses the predicted frames."},
	{"transition", "transition", "Plays the clip, then melts it into the second one."},
}

type dmoshState struct {
	clip, second, effect int
	intensity            int // tenths, 1–10
}

func init() {
	tools["dmosh"] = openDmosh
	toolFrames["play"] = playFrame
	toolTicks["play"] = playTick
	keyHandlers["play"] = playKey
}

func openDmosh(m *tuiModel) {
	st := &dmoshState{intensity: 7, second: 1}
	s := m.sub("list", "dmosh · mosh a clip")
	s.head = []gemBlock{{kind: "text", text: tuiText.DmoshHead}}
	cycle := func(p *int, n, dir int) { *p = (*p + dir + n) % n }
	s.items = []listItem{
		{key: "▸", label: "clip", value: func() string { return dmoshClips[st.clip].name },
			adjust: func(d int) { cycle(&st.clip, len(dmoshClips), d) }, explain: func() string { return dmoshClips[st.clip].detail }},
		{key: "▸", label: "effect", value: func() string { return dmoshEffects[st.effect].name },
			adjust: func(d int) { cycle(&st.effect, len(dmoshEffects), d) }, explain: func() string { return dmoshEffects[st.effect].detail }},
		{key: "▸", label: "intensity", value: func() string { return fmt.Sprintf("%.1f", float64(st.intensity)/10) },
			adjust: func(d int) { st.intensity = max(1, min(10, st.intensity+d)) }, explain: func() string { return tuiText.DmoshIntensity }},
		{key: "▸", label: "second clip", value: func() string { return dmoshClips[st.second].name },
			adjust: func(d int) { cycle(&st.second, len(dmoshClips), d) }, explain: func() string { return tuiText.DmoshSecond }},
		{key: "▶", label: "mosh it", detail: tuiText.DmoshRun, enter: func(m *tuiModel) { m.runDmosh(st) }},
	}
	s.tool = st
	m.push(s)
}

// runDmosh shows the engine's progress while it works, then plays the result.
func (m *tuiModel) runDmosh(st *dmoshState) {
	cw, rows := m.contentW(), m.bodyRows()
	m.token++
	load := &screen{kind: "loading", title: "dmosh · " + dmoshEffects[st.effect].name, accent: m.top().accent, proj: m.top().proj, token: m.token}
	m.push(load)
	if m.later == nil {
		return
	}
	job := *st
	note := func(text string) { m.send(func() { load.note = []string{text} }) }
	go func() {
		play, status := dmoshJob(job, cw, rows, note)
		m.send(func() {
			if m.top() != load {
				return
			}
			m.pop()
			if play != nil {
				play.accent, play.proj = load.accent, load.proj
				m.push(play)
			} else {
				m.status = status
			}
		})
	}()
}

var (
	dmoshTurn = make(chan struct{}, 1) // one mosh at a time on the server
	dmoshDir  = filepath.Join(os.TempDir(), "dmosh-tui")
	dmoshKeep sync.Mutex
)

func dmoshTools() (ffmpeg, cli string, ok bool) {
	ffmpeg, err1 := exec.LookPath("ffmpeg")
	cli = os.Getenv("DMOSH_CLI")
	if cli == "" {
		cli, _ = exec.LookPath("dmosh-cli")
	}
	return ffmpeg, cli, err1 == nil && cli != ""
}

// dmoshJob: make the clip(s), mosh, then decode both for the terminal.
func dmoshJob(st dmoshState, cw, rows int, note func(string)) (*screen, string) {
	ffmpeg, cli, ok := dmoshTools()
	if !ok {
		return nil, tuiText.DmoshMissing
	}
	select {
	case dmoshTurn <- struct{}{}:
	default:
		note(tuiText.DmoshWaiting)
		select {
		case dmoshTurn <- struct{}{}:
		case <-time.After(60 * time.Second):
			return nil, tuiText.DmoshBusy
		}
	}
	defer func() { <-dmoshTurn }()
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	os.MkdirAll(dmoshDir, 0o755)
	clip := func(i int) (string, error) {
		p := filepath.Join(dmoshDir, fmt.Sprintf("clip-%d.mp4", i))
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
		note(tuiText.DmoshMaking + dmoshClips[i].name)
		tmp := p + ".part.mp4"
		cmd := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", dmoshClips[i].src, "-t", "4", "-pix_fmt", "yuv420p", tmp)
		if out, err := cmd.CombinedOutput(); err != nil {
			return "", fmt.Errorf("%v: %s", err, out)
		}
		return p, os.Rename(tmp, p)
	}
	a, err := clip(st.clip)
	if err != nil {
		return nil, tuiText.DmoshFailed
	}
	inputs := []string{a}
	effect := dmoshEffects[st.effect]
	if effect.id == "transition" {
		b, err := clip(st.second)
		if err != nil {
			return nil, tuiText.DmoshFailed
		}
		inputs = append(inputs, b)
	}
	key := fmt.Sprintf("%s-%d-%d-%d", effect.id, st.clip, st.second, st.intensity)
	out := filepath.Join(dmoshDir, "mosh-"+key+".mp4")
	if _, err := os.Stat(out); err != nil {
		opts, _ := json.Marshal(map[string]any{"effect": effect.id, "intensity": float64(st.intensity) / 10, "maxDimension": 320})
		args := append([]string{string(opts), out + ".part.mp4"}, inputs...)
		cmd := exec.CommandContext(ctx, cli, args...)
		cmd.Env = append(os.Environ(), "DMOSH_FFMPEG="+ffmpeg)
		stderr, _ := cmd.StderrPipe()
		if err := cmd.Start(); err != nil {
			return nil, tuiText.DmoshFailed
		}
		sc := bufio.NewScanner(stderr)
		for sc.Scan() {
			note("dmosh-core: " + sc.Text())
		}
		if err := cmd.Wait(); err != nil {
			return nil, tuiText.DmoshFailed
		}
		os.Rename(out+".part.mp4", out)
		dmoshTidy()
	}

	// Fit 16:9 into the text column; a cell is one pixel wide and two tall.
	w := cw
	h := w * 9 / 16
	if maxH := (rows - 3) * 2; h > maxH {
		h = maxH
		w = h * 16 / 9
	}
	h -= h % 2
	if w < 8 || h < 4 {
		return nil, tuiText.DmoshTooSmall
	}
	note(tuiText.DmoshDecoding)
	moshed, err := decodeFrames(ctx, ffmpeg, out, w, h)
	if err != nil || len(moshed) == 0 {
		return nil, tuiText.DmoshFailed
	}
	source, _ := decodeFrames(ctx, ffmpeg, inputs[0], w, h)
	p := &dmoshPlay{w: w, h: h / 2, frames: moshed, source: source, playing: true, cache: map[int][]string{},
		label: fmt.Sprintf("%s, intensity %.1f, on the %s", effect.name, float64(st.intensity)/10, dmoshClips[st.clip].name)}
	if effect.id == "transition" {
		p.label += " into the " + dmoshClips[st.second].name
	}
	return &screen{kind: "play", title: "dmosh · " + effect.name, tool: p}, ""
}

// dmoshTidy keeps the last few results and drops the rest.
func dmoshTidy() {
	dmoshKeep.Lock()
	defer dmoshKeep.Unlock()
	entries, _ := filepath.Glob(filepath.Join(dmoshDir, "mosh-*.mp4"))
	if len(entries) <= 24 {
		return
	}
	type aged struct {
		path string
		at   time.Time
	}
	var all []aged
	for _, e := range entries {
		if fi, err := os.Stat(e); err == nil {
			all = append(all, aged{e, fi.ModTime()})
		}
	}
	for len(all) > 24 {
		oldest := 0
		for i := range all {
			if all[i].at.Before(all[oldest].at) {
				oldest = i
			}
		}
		os.Remove(all[oldest].path)
		all = append(all[:oldest], all[oldest+1:]...)
	}
}

// decodeFrames turns a clip into w×h RGB frames at the TUI's frame rate.
func decodeFrames(ctx context.Context, ffmpeg, path string, w, h int) ([][]byte, error) {
	cmd := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-i", path,
		"-vf", fmt.Sprintf("fps=%d,scale=%d:%d:flags=area", tuiFPS, w, h), "-frames:v", "120",
		"-f", "rawvideo", "-pix_fmt", "rgb24", "-")
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	size := w * h * 3
	var frames [][]byte
	for {
		f := make([]byte, size)
		if _, err := io.ReadFull(stdout, f); err != nil {
			break
		}
		frames = append(frames, f)
	}
	return frames, cmd.Wait()
}

// ── playing it ───────────────────────────────────────────────────────────

type dmoshPlay struct {
	w, h       int // cells
	frames     [][]byte
	source     [][]byte
	showSource bool
	pos        float64
	playing    bool
	loops      int
	label      string
	cache      map[int][]string
}

func (p *dmoshPlay) current() [][]byte {
	if p.showSource && len(p.source) > 0 {
		return p.source
	}
	return p.frames
}

// lines draws one frame as half-blocks: each cell's top and bottom pixel.
func (p *dmoshPlay) lines(i int) []string {
	key := i
	if p.showSource {
		key = -1 - i
	}
	if l, ok := p.cache[key]; ok {
		return l
	}
	f := p.current()[i]
	out := make([]string, p.h)
	for r := 0; r < p.h; r++ {
		var b strings.Builder
		lastF, lastB := -1, -1
		for x := 0; x < p.w; x++ {
			top := f[((2*r)*p.w+x)*3:]
			bot := f[((2*r+1)*p.w+x)*3:]
			tc, bc := to256(int(top[0]), int(top[1]), int(top[2])), to256(int(bot[0]), int(bot[1]), int(bot[2]))
			if tc != lastF {
				fmt.Fprintf(&b, "\x1b[38;5;%dm", tc)
				lastF = tc
			}
			if bc != lastB {
				fmt.Fprintf(&b, "\x1b[48;5;%dm", bc)
				lastB = bc
			}
			b.WriteString("▀")
		}
		b.WriteString(sgrReset)
		out[r] = b.String()
	}
	if len(p.cache) > 400 {
		p.cache = map[int][]string{}
	}
	p.cache[key] = out
	return out
}

func playTick(m *tuiModel, s *screen, dt float64) bool {
	p, ok := s.tool.(*dmoshPlay)
	if !ok || !p.playing {
		return false
	}
	frames := p.current()
	before := int(p.pos)
	p.pos += dt * tuiFPS
	if int(p.pos) >= len(frames) {
		p.loops++
		if p.loops >= 3 { // three times through, then rest on the last frame
			p.playing, p.pos = false, float64(len(frames)-1)
			return true
		}
		p.pos = 0
	}
	return int(p.pos) != before
}

func playKey(m *tuiModel, s *screen, key string) bool {
	p, ok := s.tool.(*dmoshPlay)
	if !ok {
		return false
	}
	switch {
	case key == " ":
		if !p.playing && int(p.pos) >= len(p.current())-1 {
			p.pos, p.loops = 0, 0
		}
		p.playing = !p.playing
	case key == "o":
		p.showSource = !p.showSource
		p.pos = math.Min(p.pos, float64(len(p.current())-1))
	case key == "r":
		p.pos, p.loops, p.playing = 0, 0, true
	case isBack(key) || isLeft(key):
		m.pop()
	default:
		return false
	}
	return true
}

func playFrame(m *tuiModel, s *screen) ([]string, string, string) {
	p := s.tool.(*dmoshPlay)
	cw := m.contentW()
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	frames := p.current()
	i := min(int(p.pos), len(frames)-1)
	out = append(out, p.lines(i)...)
	showing := tuiText.DmoshShowingMoshed
	if p.showSource {
		showing = tuiText.DmoshShowingSource
	}
	out = append(out, sgrItalic+clip(p.label+" · "+showing, cw)+sgrReset)
	return out, tuiText.PlayKeys, fmt.Sprintf("%d/%d", i+1, len(frames))
}
