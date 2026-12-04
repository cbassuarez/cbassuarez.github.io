package main

// String joins the existing browser room. The picture below follows actual
// pluck events; an idle room stays still. Configure explicitly opens the same
// shared browser lobby, whose existing String engine provides local sound.

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"strings"
	"time"

	"github.com/gliderlabs/ssh"
	"github.com/gorilla/websocket"
)

const (
	stringSessionMax     = 10 * time.Minute
	stringShowFor        = 2500 * time.Millisecond
	stringPluckMax       = 32
	stringArrowFineCents = 5.0
	stringArrowMaxCents  = 200.0
	stringArrowRise      = 1500 * time.Millisecond
	stringArrowPause     = 350 * time.Millisecond
	stringArrowMaxGap    = 100 * time.Millisecond
)

// Terminals report repeat key presses rather than key-up. Infer a held arrow
// from cadence, using time.Time's monotonic clock in the live session. A slow
// arrival contributes at most100ms, so lag cannot jump the acceleration curve.
type stringArrowMotion struct {
	direction int
	last      time.Time
	held      time.Duration
}

func (motion *stringArrowMotion) stepCents(direction int, now time.Time) float64 {
	if direction != -1 && direction != 1 {
		*motion = stringArrowMotion{}
		return 0
	}
	gap := now.Sub(motion.last)
	if motion.last.IsZero() || direction != motion.direction || gap <= 0 || gap > stringArrowPause {
		motion.held = 0
	} else {
		motion.held = min(motion.held+min(gap, stringArrowMaxGap), stringArrowRise)
	}
	motion.direction, motion.last = direction, now
	u := float64(motion.held) / float64(stringArrowRise)
	curve := u * u * (3 - 2*u) // smooth slope at both the fine and wide ends
	return float64(direction) * (stringArrowFineCents + (stringArrowMaxCents-stringArrowFineCents)*curve)
}

func stringPositionWithCents(position, cents float64) float64 {
	// Match the shared browser's logarithmic41.2..1046.5Hz position mapping.
	// Identity octave/detune offsets cancel when measuring a relative interval.
	spanCents := 1200 * math.Log2(1046.5/41.2)
	return stringPosition(position + cents/spanCents)
}

type stringEvent struct {
	Type    string        `json:"type"`
	Who     string        `json:"who"`
	Source  string        `json:"source,omitempty"`
	T       int64         `json:"t"`
	X       float64       `json:"x"`
	Plucks  []stringEvent `json:"plucks"`
	Cursors []stringEvent `json:"cursors"`
}

type stringPluck struct {
	x     float64
	at    time.Time // arrival here, not a claim about acoustic latency
	who   string    // same room identity/color contract as the browser
	local bool      // a successful socket write, not a remote acknowledgement
}

type stringState struct {
	me          string
	pos         float64
	seen        map[string]time.Time
	plucks      []stringPluck
	joined      bool
	localSent   int
	received    int
	soundStatus string
}

func stringPosition(x float64) float64 {
	if math.IsNaN(x) || math.IsInf(x, 0) {
		return 0.5
	}
	return minf(1, maxf(0, x))
}

func (st *stringState) note(e stringEvent, now time.Time) {
	if st.seen == nil {
		st.seen = map[string]time.Time{}
	}
	switch e.Type {
	case "hello":
		st.me, st.joined = e.Who, true
		for _, c := range e.Cursors {
			st.seen[c.Who] = now
		}
		// The hello also contains historical plucks. Do not animate them as
		// new events or count them as someone playing during this visit.
	case "join", "cursor":
		st.seen[e.Who] = now
	case "leave":
		delete(st.seen, e.Who)
	case "pluck":
		st.seen[e.Who] = now
		st.received++
		st.addPluck(stringPosition(e.X), now, false, e.Who)
	}
}

func (st *stringState) addPluck(x float64, now time.Time, local bool, identity ...string) {
	who := st.me
	if len(identity) > 0 {
		who = identity[0]
	}
	st.plucks = append(st.plucks, stringPluck{x: x, at: now, local: local, who: who})
	if len(st.plucks) > stringPluckMax {
		st.plucks = st.plucks[len(st.plucks)-stringPluckMax:]
	}
}

func (st *stringState) prune(now time.Time) {
	keep := st.plucks[:0]
	for _, p := range st.plucks {
		if now.Sub(p.at) >= 0 && now.Sub(p.at) < stringShowFor {
			keep = append(keep, p)
		}
	}
	st.plucks = keep
	for who, at := range st.seen {
		if now.Sub(at) >= time.Minute {
			delete(st.seen, who)
		}
	}
}

// stringWave is a bounded, event-driven trace. Its expansion measures elapsed
// time since a sent/received event, not a simulated or measured audio waveform.
func stringWave(plucks []stringPluck, width int, now time.Time, identity ...string) []string {
	if width < 1 {
		return nil
	}
	const rows = 5
	cells := make([][]rune, rows)
	owners := make([][]string, rows)
	for y := range cells {
		cells[y] = []rune(strings.Repeat(" ", width))
		owners[y] = make([]string, width)
	}
	for x := 0; x < width; x++ {
		cells[2][x] = '─'
		if len(identity) > 0 {
			owners[2][x] = identity[0]
		}
	}
	for _, p := range plucks {
		age := now.Sub(p.at)
		if age < 0 || age >= stringShowFor {
			continue
		}
		progress := float64(age) / float64(stringShowFor)
		origin := int(stringPosition(p.x) * float64(width-1))
		radius := progress * float64(width) * 0.65
		for x := 0; x < width; x++ {
			distance := math.Abs(float64(x - origin))
			envelope := maxf(0, 1-math.Abs(distance-radius)/4) * (1 - progress)
			y := 2 - int(math.Round(2*envelope*math.Cos((distance-radius)*0.75)))
			if y != 2 && y >= 0 && y < rows {
				cells[y][x] = '·'
				owners[y][x] = p.who
			}
		}
		mark := 'o'
		if p.local {
			mark = '*'
		}
		if progress > 0.7 {
			mark = '·'
		}
		cells[2][origin] = mark
		owners[2][origin] = p.who
	}
	lines := make([]string, rows)
	for y := range cells {
		var row strings.Builder
		last := ""
		for x, r := range cells[y] {
			if r != ' ' {
				ink := stringIdentityInk(owners[y][x])
				if ink != last {
					row.WriteString(ink)
					last = ink
				}
			}
			row.WriteRune(r)
		}
		if last != "" {
			row.WriteString(sgrReset)
		}
		lines[y] = row.String()
	}
	return lines
}

func stringClip(text string, width int) string {
	if width < 1 {
		return ""
	}
	r := []rune(text)
	if len(r) > width {
		r = r[:width]
	}
	return string(r)
}

// frame uses the actual PTY dimensions. Even a small terminal gets a bounded
// frame; there is no hidden 48-column track extending beyond its right edge.
func (st *stringState) frame(w, h int, now time.Time, embedded bool) []string {
	if w < 1 {
		w = 80
	}
	if h < 1 {
		h = 24
	}
	st.prune(now)
	lines := make([]string, h)
	margin := 2
	if w < 30 {
		margin = 1
	}
	width := w - margin*2
	if width < 1 {
		width, margin = 1, 0
	}
	put := func(row int, text string) {
		if row >= 0 && row < h {
			if visibleWidth(text) > width {
				text = stringClip(ansiSeq.ReplaceAllString(text, ""), width)
			}
			lines[row] = strings.Repeat(" ", margin) + text
		}
	}
	put(0, "String")
	if h < 9 {
		put(1, "space plucks; Enter sound; q returns")
		if h > 3 {
			put(2, "Configure sound · Enter/s")
		}
		if h > 4 {
			put(h-1, stringWave(st.plucks, width, now, st.me)[2])
		}
		if h > 5 {
			put(h-2, fmt.Sprintf("%.2f%% position", st.pos*100))
		}
		return lines
	}
	if width < 58 || h < 18 {
		put(1, "Configure sound · Enter/s opens shared lobby")
		put(2, "enable sound there, then play here.")
		if st.soundStatus != "" {
			put(2, st.soundStatus)
		}
	} else {
		put(1, "one shared instrument. you are one string.")
		put(2, "Configure sound · Enter/s opens the shared browser lobby")
		put(3, "enable sound there, then play from this terminal.")
		if st.soundStatus != "" {
			put(3, st.soundStatus)
		}
	}
	waveCount := min(5, max(1, h-8))
	waveTop := 3 + max(0, (h-13)/2)
	wave := stringWave(st.plucks, width, now, st.me)
	first := (len(wave) - waveCount) / 2
	for i := 0; i < waveCount; i++ {
		put(waveTop+i, wave[first+i])
	}
	cursor := int(stringPosition(st.pos) * float64(width-1))
	put(waveTop+waveCount, strings.Repeat(" ", cursor)+"^")
	state := "joining the room…"
	if st.joined {
		state = fmt.Sprintf("%d sent here · %d received", st.localSent, st.received)
	}
	if h >= 18 && width >= 58 {
		put(h-5, "a sent mark does not confirm anyone heard it.")
	}
	put(h-4, state)
	put(h-3, fmt.Sprintf("%.2f%% position · * sent here; o received", st.pos*100))
	put(h-2, "space pluck · ←/→ tune (hold widens) · Enter/s sound")
	leave := "q/esc leave String"
	if embedded {
		leave = "q/esc return"
	}
	put(h-1, leave)
	for i, row := range lines {
		if i == 0 {
			lines[i] = sgrBold + row + sgrReset
		}
	}
	return lines
}

// playString owns a clean standalone terminal visit. An embedded visit calls the
// embedded version so the outer alternate screen is not entered or left twice.
func playString(s ssh.Session, c *Content, v Visitor, keys <-chan string) string {
	fmt.Fprint(s, "\x1b[?1049h"+bg(16)+fg(colWhite)+"\x1b[?25l\x1b[2J\x1b[H")
	reason := playStringSession(s, c, v, keys, false)
	fmt.Fprint(s, sgrReset+"\x1b[?25h\x1b[?1049l")
	if reason != "" {
		fmt.Fprint(crlfWriter{s}, reason+"\n")
	} else {
		fmt.Fprint(crlfWriter{s}, "left String.\n")
	}
	return reason
}

func playStringInLetter(s ssh.Session, c *Content, v Visitor, keys <-chan string) string {
	return playStringSession(s, c, v, keys, true)
}

func stringSocketHTTPURL(workerURL string) (*url.URL, error) {
	httpURL, err := url.Parse(strings.TrimRight(workerURL, "/") + "/api/string/socket")
	if err != nil || (httpURL.Scheme != "http" && httpURL.Scheme != "https") || httpURL.Host == "" || httpURL.User != nil {
		return nil, fmt.Errorf("invalid String worker address")
	}
	var identity [6]byte
	if _, err := rand.Read(identity[:]); err != nil {
		return nil, err
	}
	query := httpURL.Query()
	query.Set("who", hex.EncodeToString(identity[:]))
	query.Set("source", "ssh") // A hint only; the Worker verifies the signed relay.
	httpURL.RawQuery = query.Encode()
	return httpURL, nil
}

func configureStringSound(s ssh.Session) string {
	if !browserOpenerCommand(s.Command()) {
		return "Configure needs the portfolio launcher: cbassuarez.com/access"
	}
	if err := writeBrowserOpenRequest(s.Stderr(), stringLobbyURL); err != nil {
		return "could not open the shared lobby; try Configure again."
	}
	return "shared lobby opened; enable sound there, then play here."
}

func playStringSession(s ssh.Session, c *Content, v Visitor, keys <-chan string, embedded bool) string {
	httpURL, err := stringSocketHTTPURL(c.WorkerURL)
	if err != nil {
		return "the string is unreachable right now. return and try again."
	}
	wsURL := *httpURL
	wsURL.Scheme = strings.Replace(httpURL.Scheme, "http", "ws", 1)
	headers := signRelay(c.RelaySecret, "GET", httpURL, nil, v, time.Now())
	if c.RelaySecret == "" {
		headers = map[string][]string{}
	}
	headers.Set("User-Agent", userAgent)
	dialer := *websocket.DefaultDialer
	dialer.HandshakeTimeout = 5 * time.Second
	conn, _, err := dialer.DialContext(s.Context(), wsURL.String(), headers)
	if err != nil {
		return "the string is unreachable right now. return and try again."
	}
	defer conn.Close()
	conn.SetReadLimit(64 << 10)

	st := &stringState{pos: 0.5, seen: map[string]time.Time{}}
	var arrowMotion stringArrowMotion
	if v.Credential != "" {
		st.pos = float64(int(v.Credential[0])%40+5) / 50
	}
	pty, winCh, _ := s.Pty()
	w, h := pty.Window.Width, pty.Window.Height
	sw := &screenWriter{w: s}
	draw := func() { sw.draw(mtaFrame(st.frame(w, h, time.Now(), embedded), max(1, w))) }
	draw()

	events := make(chan stringEvent, 16)
	closed := make(chan struct{})
	finished := make(chan struct{})
	defer close(finished)
	go func() {
		defer close(closed)
		for {
			_, raw, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var event stringEvent
			if json.Unmarshal(raw, &event) != nil {
				continue
			}
			select {
			case events <- event:
			case <-finished:
				return
			}
		}
	}()
	send := func(msg map[string]any) error {
		_ = conn.SetWriteDeadline(time.Now().Add(2 * time.Second))
		return conn.WriteJSON(msg)
	}
	ticker := time.NewTicker(80 * time.Millisecond)
	defer ticker.Stop()
	heartbeat := time.NewTicker(25 * time.Second)
	defer heartbeat.Stop()
	cursorHeartbeat := time.NewTicker(2500 * time.Millisecond)
	defer cursorHeartbeat.Stop()
	limit := time.NewTimer(stringSessionMax)
	defer limit.Stop()
	greeting := time.NewTimer(8 * time.Second)
	defer greeting.Stop()
	for {
		select {
		case <-s.Context().Done():
			return ""
		case <-closed:
			return "the string connection closed. return and try again."
		case event := <-events:
			st.note(event, time.Now())
			if event.Type == "hello" {
				if err := send(map[string]any{"type": "cursor", "x": st.pos}); err != nil {
					return "the string connection closed. return and try again."
				}
			}
			draw()
		case in, ok := <-keys:
			if !ok {
				return ""
			}
			switch in {
			case "q", "\x1b", "\x03", "\x04":
				return ""
			case "\r", "\n", "s":
				st.soundStatus = configureStringSound(s)
			case " ":
				if !st.joined {
					continue
				}
				x := st.pos
				if err := send(map[string]any{"type": "pluck", "x": x, "y": 0.5, "force": 0.7, "pull": 0.5, "speed": 0.5, "width": 0.5, "sign": 1}); err != nil {
					return "the pluck could not be sent. return and try again."
				}
				st.localSent++
				st.addPluck(x, time.Now(), true)
			case "\x1b[C", "\x1bOC", "l", "\x1b[D", "\x1bOD", "h":
				direction := 1
				if in == "\x1b[D" || in == "\x1bOD" || in == "h" {
					direction = -direction
				}
				st.pos = stringPositionWithCents(st.pos, arrowMotion.stepCents(direction, time.Now()))
				if st.joined {
					if err := send(map[string]any{"type": "cursor", "x": st.pos}); err != nil {
						return "the string connection closed. return and try again."
					}
				}
			}
			draw()
		case win, ok := <-winCh:
			if !ok {
				winCh = nil
				continue
			}
			w, h = win.Width, win.Height
			sw.reset()
			draw()
		case <-greeting.C:
			if !st.joined {
				return "the string room did not answer. return and try again."
			}
		case <-limit.C:
			return "ten minutes: the string lets you go. come back any time."
		case now := <-heartbeat.C:
			if err := send(map[string]any{"type": "ping", "t": now.UnixMilli()}); err != nil {
				return "the string connection closed. return and try again."
			}
		case <-cursorHeartbeat.C:
			// The shared lobby expires cursors after five seconds. Match its
			// browser heartbeat so an idle SSH visitor remains present there.
			if st.joined {
				if err := send(map[string]any{"type": "cursor", "x": st.pos}); err != nil {
					return "the string connection closed. return and try again."
				}
			}
		case <-ticker.C:
			// Incremental screenWriter output stays silent while the room is
			// idle, even though timers continue checking expiry and disconnect.
			draw()
		}
	}
}

func minf(a, b float64) float64 {
	if a < b {
		return a
	}
	return b
}

func maxf(a, b float64) float64 {
	if a > b {
		return a
	}
	return b
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}
