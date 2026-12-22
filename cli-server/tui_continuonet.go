package main

// ContinuoNet's screens: choose or write a bass, then watch what the player's hands do with it.

import (
	"context"
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

type continuoDesk struct {
	bass               int // an index into continuoBasses, or -1 for the visitor's own
	own                string
	key, meter, rounds int
	organ              bool
}

// continuoStage is one performance on screen.
type continuoStage struct {
	desk      *continuoDesk
	request   continuoRequest
	plan      *continuoPlan
	reading   *continuoReading
	wav       []byte
	pos       float64
	playing   bool
	sounding  bool
	listeners int
	low, high int
}

func init() {
	tools["continuonet"] = openContinuo
	toolFrames["continuonet-write"] = continuoWriteFrame
	keyHandlers["continuonet-write"] = continuoWriteKey
	toolFrames["continuonet"] = continuoStageFrame
	keyHandlers["continuonet"] = continuoStageKey
	toolTicks["continuonet"] = continuoStageTick
}

func openContinuo(m *tuiModel) {
	keys, meters := continuoNames()
	basses := continuoBasses()
	if len(keys) == 0 || len(basses) == 0 {
		m.status = tuiText.ContinuoMissing
		return
	}
	d := &continuoDesk{rounds: 2, organ: true}
	for i, b := range basses {
		if b.Name == "Bourrée" {
			d.bass = i
		}
	}
	s := m.sub("list", "ContinuoNet · a neural network at the keyboard")
	s.head = []gemBlock{{kind: "text", text: tuiText.ContinuoHead}}
	cycle := func(p *int, n, dir int) { *p = (*p + dir + n) % n }
	mine := func() bool { return d.bass < 0 }
	fixed := func(own, preset string) string {
		if mine() {
			return own
		}
		return preset
	}
	s.items = []listItem{
		{key: "▸", label: "bass", value: func() string {
			if mine() {
				return "your own"
			}
			return basses[d.bass].Name
		}, adjust: func(dir int) {
			if mine() {
				d.bass = 0
				return
			}
			cycle(&d.bass, len(basses), dir)
		}, explain: func() string {
			if mine() {
				return d.own
			}
			return basses[d.bass].By
		}},
		{key: "✎", label: "write your own", detail: tuiText.ContinuoWrite, enter: func(m *tuiModel) {
			w := m.sub("continuonet-write", "ContinuoNet · write a bass")
			w.tool = d
			m.push(w)
		}},
		{key: "▸", label: "key", value: func() string {
			if mine() {
				return keys[d.key]
			}
			return basses[d.bass].Key
		}, adjust: func(dir int) {
			if mine() {
				cycle(&d.key, len(keys), dir)
			}
		}, explain: func() string {
			return fixed("The key signature of your bass. m means minor.", "This bass sets its own key.")
		}},
		{key: "▸", label: "meter", value: func() string {
			if mine() {
				return meters[d.meter]
			}
			return basses[d.bass].Meter
		}, adjust: func(dir int) {
			if mine() {
				cycle(&d.meter, len(meters), dir)
			}
		}, explain: func() string { return fixed("Where the strong beats fall.", "This bass sets its own meter.") }},
		{key: "▸", label: "rounds", value: func() string { return fmt.Sprint(d.rounds) },
			adjust:  func(dir int) { d.rounds = max(1, min(4, d.rounds+dir)) },
			explain: func() string { return "How many times the bass goes round. A long bass gets fewer." }},
		{key: "▸", label: "instrument", value: func() string { return d.instrument() },
			adjust: func(int) { d.organ = !d.organ }, explain: func() string { return "Both are recordings of real instruments, tuned to A 415." }},
		{key: "♪", label: "sound", detail: tuiText.ContinuoSound, enter: continuoSound},
		{key: "▶", label: "play it", detail: tuiText.ContinuoPlay, enter: func(m *tuiModel) { m.playContinuo(d, d.request()) }},
	}
	s.sel = len(s.items) - 1
	s.tool = d
	m.push(s)
}

func (d *continuoDesk) instrument() string {
	if d.organ {
		return "organ"
	}
	return "harpsichord"
}

func (d *continuoDesk) request() continuoRequest {
	r := continuoRequest{Rounds: d.rounds, Instrument: d.instrument(), Seed: continuoSeed()}
	if d.bass >= 0 {
		r.Preset = continuoBasses()[d.bass].Name
		return r
	}
	keys, meters := continuoNames()
	r.Text, r.Key, r.Meter = d.own, keys[d.key], meters[d.meter]
	return r
}

// openContinuoWith goes straight to a bass given on the command line.
func openContinuoWith(m *tuiModel, args []string) {
	openContinuo(m)
	r, _, _, err := parseContinuoArgs(args)
	d, ok := m.top().tool.(*continuoDesk)
	if !ok || err == nil && r.Text == "" && r.Preset == "" {
		return
	}
	if err != nil {
		m.status = err.Error()
		return
	}
	d.organ, d.rounds, d.own = r.Instrument == "organ", min(4, r.Rounds), r.Text
	keys, meters := continuoNames()
	for i, k := range keys {
		if k == r.Key {
			d.key = i
		}
	}
	for i, k := range meters {
		if k == r.Meter {
			d.meter = i
		}
	}
	d.bass = -1
	for i, b := range continuoBasses() {
		if r.Preset != "" && strings.EqualFold(b.Name, r.Preset) {
			d.bass = i
		}
	}
	m.playContinuo(d, r)
}

func (m *tuiModel) playContinuo(d *continuoDesk, r continuoRequest) {
	p, err := planContinuo(r, continuoMost)
	if err != nil {
		m.status = err.Error()
		return
	}
	m.token++
	load := &screen{kind: "loading", title: "ContinuoNet · finding a way to play it", accent: m.top().accent, proj: m.top().proj, portfolio: m.top().portfolio, token: m.token}
	load.note = []string{p.describe()}
	m.push(load)
	if m.later == nil {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		select {
		case <-m.done:
			cancel()
		case <-ctx.Done():
		}
	}()
	go func() {
		defer cancel()
		reading, wav, err := performContinuo(ctx, p, 22050, func() { m.send(func() { load.note = []string{tuiText.ContinuoWaiting} }) })
		m.send(func() {
			if m.top() != load {
				return
			}
			m.pop()
			if err != nil {
				m.status = err.Error()
				return
			}
			s := m.sub("continuonet", "ContinuoNet · "+continuoTitle(p))
			st := &continuoStage{desk: d, request: r, plan: p, reading: reading, wav: wav}
			st.low, st.high = continuoRange(reading)
			s.tool = st
			m.push(s)
			st.start(m)
		})
	}()
}

func continuoTitle(p *continuoPlan) string {
	if p.Name != "" {
		return p.Name
	}
	return "your bass"
}

func continuoRange(r *continuoReading) (low, high int) {
	low, high = 127, 0
	for _, n := range r.Notes {
		low, high = min(low, int(n[0])), max(high, int(n[0]))
	}
	return
}

// continuoSound opens the sound tab, or shows its address to a visitor without the launcher.
func continuoSound(m *tuiModel) {
	if m.c == nil || m.c.tenneySound == nil {
		m.status = "sound is unavailable on this server."
		return
	}
	if m.tenneyRoom != nil && m.tenneyRoom.Ended() {
		m.tenneyRoom = nil
	}
	if m.tenneyRoom == nil {
		room, err := m.c.tenneySound.NewRoom()
		if err != nil {
			m.status = "sound is busy; try again shortly."
			return
		}
		m.tenneyRoom = room
	}
	if m.browserOpener {
		m.intent = &tuiIntent{kind: "open-browser", text: m.tenneyRoom.URL()}
		m.status = "opening sound in your browser; enable it there, then come back and press space."
		return
	}
	if m.top().kind == "continuonet" {
		m.status = "open the sound link above, enable sound there, then come back and press space."
		return
	}
	// Outside a performance the ordinary link screen shows it, with its QR and copy key.
	m.open(docLink{kind: linkWeb, url: m.tenneyRoom.URL(), target: m.tenneyRoom.URL(), label: "Sound for this visit"})
}

func (st *continuoStage) start(m *tuiModel) {
	st.pos, st.playing = 0, true
	st.sounding = m.tenneyRoom != nil && m.tenneyRoom.Listeners() > 0 && m.tenneyRoom.Play(st.wav)
}

func (st *continuoStage) stop(m *tuiModel) {
	if st.sounding && m.tenneyRoom != nil {
		m.tenneyRoom.Play(continuoSilence)
	}
	st.playing, st.sounding = false, false
}

// A tab plays the newest thing it was sent, so an instant of silence stops the last one.
var continuoSilence = func() []byte {
	const n = 441
	b := append([]byte("RIFF"), le32(36+2*n)...)
	b = append(b, "WAVEfmt "...)
	b = append(b, le32(16)...)
	b = append(b, 1, 0, 1, 0)
	b = append(b, le32(22050)...)
	b = append(b, le32(44100)...)
	b = append(b, 2, 0, 16, 0)
	b = append(b, "data"...)
	b = append(b, le32(2*n)...)
	return append(b, make([]byte, 2*n)...)
}()

func le32(n int) []byte { return []byte{byte(n), byte(n >> 8), byte(n >> 16), byte(n >> 24)} }

func continuoStageTick(m *tuiModel, s *screen, dt float64) bool {
	st := s.tool.(*continuoStage)
	n := 0
	if m.tenneyRoom != nil {
		n = m.tenneyRoom.Listeners()
	}
	changed := n != st.listeners
	st.listeners = n
	if !st.playing {
		return changed
	}
	if st.pos += dt; st.pos >= st.length() {
		st.playing, st.sounding = false, false
	}
	return true
}

func (st *continuoStage) length() float64 { return math.Min(st.reading.Length, continuoMost) }

func continuoStageKey(m *tuiModel, s *screen, key string) bool {
	st := s.tool.(*continuoStage)
	turn := continuoWindow(m)
	switch {
	case isBack(key):
		st.stop(m)
		m.pop()
	case key == " " || isEnter(key):
		if st.playing {
			st.stop(m)
		} else {
			st.start(m)
		}
	case key == "n":
		st.stop(m)
		r := st.request
		r.Seed = continuoSeed()
		m.pop()
		m.playContinuo(st.desk, r)
	case key == "s":
		continuoSound(m)
	case key == "y" && m.tenneyRoom != nil && !m.tenneyRoom.Ended():
		m.intent = &tuiIntent{kind: "copy", text: m.tenneyRoom.URL()}
	case isRight(key) && !st.playing:
		if st.pos+turn < st.length() {
			st.pos = (math.Floor(st.pos/turn) + 1) * turn
		}
	case isLeft(key) && !st.playing:
		st.pos = math.Max(0, (math.Ceil(st.pos/turn)-1)*turn)
	case key == "q" || key == "\x03" || key == "\x04":
		st.stop(m)
		return false
	default:
		return false
	}
	return true
}

// continuoWindow is how many seconds fit across the screen, at about nine columns a second.
func continuoWindow(m *tuiModel) float64 { return float64(max(10, m.contentW()-4)) / 9 }

func continuoStageFrame(m *tuiModel, s *screen) ([]string, string, string) {
	st := s.tool.(*continuoStage)
	cw := m.contentW()
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	rows := m.bodyRows()
	if rows > 12 {
		about := st.plan.describe()
		if st.reading.Cut {
			about += fmt.Sprintf(" Its first %.0f seconds.", continuoMost)
		}
		out = append(out, wrapWords(about, cw, "", "")...)
	}
	switch {
	case st.listeners > 0:
		out = append(out, clip("sound connected", cw))
	case m.tenneyRoom != nil && !m.tenneyRoom.Ended() && !m.browserOpener:
		// Never clipped: the whole address is the way in for a terminal without clickable links.
		for i, l := range hardWrap(m.tenneyRoom.URL(), cw) {
			if i == 0 {
				out = append(out, clip("sound link, y copies it:", cw))
			}
			out = append(out, link(m.tenneyRoom.URL(), l))
		}
	default:
		out = append(out, clip("silent so far · s for sound", cw))
	}
	out = append(out, st.roll(cw, max(4, rows-len(out)-3), continuoWindow(m))...)
	return out, tuiText.ContinuoKeys, ""
}

// roll draws the keys struck, two to a row, with the bass written underneath.
func (st *continuoStage) roll(cw, rows int, window float64) []string {
	cols, low := max(6, cw-4), st.low
	step := max(1, int(math.Ceil(float64(st.high-low+1)/float64(2*rows))))
	rows = (st.high-low)/step/2 + 1
	page := math.Floor(math.Min(st.pos, st.length()-.001)/window) * window
	at := func(t float64) int { return int(math.Round((t - page) / window * float64(cols))) }
	grid := make([][]byte, 2*rows)
	for i := range grid {
		grid[i] = make([]byte, cols)
	}
	isBass := map[int]bool{} // the lowest key struck with each written bass note
	for _, b := range st.reading.Bass {
		lowest := -1
		for i, n := range st.reading.Notes {
			if math.Abs(n[1]-b) < .06 && (lowest < 0 || n[0] < st.reading.Notes[lowest][0]) {
				lowest = i
			}
		}
		if lowest >= 0 {
			isBass[lowest] = true
		}
	}
	for i, n := range st.reading.Notes {
		from, to := at(n[1]), max(at(n[2]), at(n[1])+1)
		if to <= 0 || from >= cols {
			continue
		}
		row := grid[(int(n[0])-low)/step]
		if from > 0 && row[from-1] != 0 {
			row[from-1] = 0 // a gap, so that a repeated key reads as struck again
		}
		mark := byte(1)
		if isBass[i] {
			mark = 2
		}
		for x := max(0, from); x < min(cols, to); x++ {
			row[x] = mark
		}
	}
	head := -1
	if st.playing || st.pos > 0 && st.pos < st.length() {
		head = max(0, min(cols-1, at(st.pos)))
	}
	ink := map[byte]int{1: mtaRed, 2: mtaBlue}
	var out []string
	for r := rows - 1; r >= 0; r-- {
		name := "    "
		for _, k := range []int{2 * r, 2*r + 1} {
			for m := low + k*step; m < low+(k+1)*step; m++ {
				if m%12 == 0 {
					name = fmt.Sprintf("C%-3d", m/12-1)
				}
			}
		}
		var b strings.Builder
		b.WriteString(name)
		style := ""
		for x := 0; x < cols; x++ {
			lower, upper := grid[2*r][x], grid[2*r+1][x]
			want, cell := "", " "
			if x == head {
				want = bg(colMuted)
			}
			switch {
			case upper != 0 && lower != 0:
				want, cell = fg(ink[upper])+bg(ink[lower]), "▀"
			case upper != 0:
				want, cell = want+fg(ink[upper]), "▀"
			case lower != 0:
				want, cell = want+fg(ink[lower]), "▄"
			}
			if want != style {
				b.WriteString(sgrReset + want)
				style = want
			}
			b.WriteString(cell)
		}
		b.WriteString(sgrReset)
		out = append(out, b.String())
	}
	names, figs := []rune(strings.Repeat(" ", cols)), []rune(strings.Repeat(" ", cols))
	free := 0
	for i, t := range st.reading.Bass {
		x := at(t)
		name, fig := st.plan.label(i)
		wide := max(utf8.RuneCountInString(name), utf8.RuneCountInString(fig))
		if x < free || x+wide > cols {
			continue
		}
		copy(names[x:], []rune(name))
		copy(figs[x:], []rune(fig))
		free = x + wide + 1
	}
	return append(out, "    "+strings.TrimRight(string(names), " "), "    "+strings.TrimRight(string(figs), " "))
}

func continuoWriteKey(m *tuiModel, s *screen, key string) bool {
	d := s.tool.(*continuoDesk)
	switch {
	case key == "\x03" || key == "\x04":
		return false
	case key == "\x1b":
		m.pop()
	case isEnter(key):
		if strings.TrimSpace(d.own) == "" {
			m.status = "write a bass first, such as C3 G2 A2:6 F2"
			return true
		}
		was := d.bass
		d.bass = -1
		r := d.request()
		if _, err := planContinuo(r, continuoMost); err != nil {
			d.bass = was
			m.status = err.Error()
			return true
		}
		m.pop()
		m.playContinuo(d, r)
	case key == "\x7f" || key == "\x08":
		if r := []rune(d.own); len(r) > 0 {
			d.own = string(r[:len(r)-1])
		}
	case key == "\x15":
		d.own = ""
	case isUp(key) && len(key) > 1, isDown(key) && len(key) > 1:
		keys, _ := continuoNames()
		dir := 1
		if isDown(key) {
			dir = len(keys) - 1
		}
		d.key = (d.key + dir) % len(keys)
	case key == "\t":
		_, meters := continuoNames()
		d.meter = (d.meter + 1) % len(meters)
	case utf8.RuneCountInString(key) == 1 && key[0] >= ' ':
		if utf8.RuneCountInString(d.own) < 400 {
			d.own += key
		}
	}
	return true
}

func continuoWriteFrame(m *tuiModel, s *screen) ([]string, string, string) {
	d := s.tool.(*continuoDesk)
	cw := m.contentW()
	keys, meters := continuoNames()
	out := []string{chip(clip(s.title, cw-2), s.accent)}
	for _, l := range tuiText.ContinuoHow {
		if more := wrapWords(l, cw, "", ""); len(out)+len(more)+3 <= m.bodyRows() {
			out = append(out, more...)
		}
	}
	return append(out, "", clip("key "+keys[d.key]+" · meter "+meters[d.meter], cw), vppField("bass", d.own, true, s.accent, cw)), tuiText.ContinuoWriteKeys, ""
}
