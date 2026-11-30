package main

// `ssh -t ssh.cbassuarez.com string`: play /labs/string from a terminal.
// The terminal joins the same room as the browsers. You can't hear anything
// here; the people in the browser hear you. Space plucks, arrows move along
// the string, q leaves.

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gliderlabs/ssh"
	"github.com/gorilla/websocket"
)

const (
	stringTrackWidth = 48
	stringSessionMax = 10 * time.Minute
	stringShowFor    = 2500 * time.Millisecond
)

type stringEvent struct {
	Type    string        `json:"type"`
	Who     string        `json:"who"`
	T       int64         `json:"t"`
	X       float64       `json:"x"`
	Plucks  []stringEvent `json:"plucks"`
	Cursors []stringEvent `json:"cursors"`
}

type stringState struct {
	mu     sync.Mutex
	me     string
	pos    float64
	seen   map[string]time.Time
	plucks []stringEvent
}

func (st *stringState) note(e stringEvent) {
	st.mu.Lock()
	defer st.mu.Unlock()
	now := time.Now()
	switch e.Type {
	case "hello":
		st.me = e.Who
		for _, c := range e.Cursors {
			st.seen[c.Who] = now
		}
	case "join", "cursor":
		st.seen[e.Who] = now
	case "pluck":
		st.seen[e.Who] = now
		e.T = now.UnixMilli()
		st.plucks = append(st.plucks, e)
	}
}

// line draws the string as one row: plucks as marks along it, you as ^.
func (st *stringState) line() string {
	st.mu.Lock()
	defer st.mu.Unlock()
	now := time.Now()
	cells := []rune(strings.Repeat("-", stringTrackWidth))
	keep := st.plucks[:0]
	for _, p := range st.plucks {
		age := now.Sub(time.UnixMilli(p.T))
		if age > stringShowFor {
			continue
		}
		keep = append(keep, p)
		i := int(p.X * float64(stringTrackWidth-1))
		mark := 'o'
		if p.Who == st.me {
			mark = '*'
		}
		if age > stringShowFor/2 {
			mark = '.'
		}
		cells[i] = mark
	}
	st.plucks = keep
	here := 0
	for who, at := range st.seen {
		if who != st.me && now.Sub(at) < time.Minute {
			here++
		}
	}
	cursor := strings.Repeat(" ", int(st.pos*float64(stringTrackWidth-1))) + "^"
	return fmt.Sprintf("\r\x1b[2K  [%s]  %d other%s here\r\n\x1b[2K   %s\x1b[1A\r", string(cells), here, plural(here), cursor)
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

func playString(s ssh.Session, c *Content, v Visitor) {
	out := crlfWriter{s}
	httpURL, err := url.Parse(c.WorkerURL + "/api/string/socket")
	if err != nil {
		fmt.Fprint(out, "the string is unreachable right now.\n")
		return
	}
	wsURL := *httpURL
	wsURL.Scheme = strings.Replace(httpURL.Scheme, "http", "ws", 1)

	headers := signRelay(c.RelaySecret, "GET", httpURL, nil, v, time.Now())
	if c.RelaySecret == "" {
		headers = map[string][]string{}
	}
	headers.Set("User-Agent", userAgent)
	conn, _, err := websocket.DefaultDialer.Dial(wsURL.String(), headers)
	if err != nil {
		fmt.Fprint(out, "the string is unreachable right now.\n")
		return
	}
	defer conn.Close()

	st := &stringState{pos: 0.5, seen: map[string]time.Time{}}
	if v.Credential != "" {
		// Start somewhere of your own along the string.
		st.pos = float64(int(v.Credential[0])%40+5) / 50
	}

	fmt.Fprint(out, "String: one shared instrument, and you are one string on it.\n")
	fmt.Fprint(out, "people in the browser hear you; you'll see their plucks.\n")
	fmt.Fprint(out, "space plucks · left/right move · q leaves\n\n\n")

	done := make(chan struct{})
	var once sync.Once
	stop := func() { once.Do(func() { close(done) }) }

	go func() { // the room
		defer stop()
		for {
			_, raw, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var e stringEvent
			if json.Unmarshal(raw, &e) == nil {
				st.note(e)
			}
		}
	}()

	send := func(msg map[string]any) {
		b, _ := json.Marshal(msg)
		_ = conn.WriteMessage(websocket.TextMessage, b)
	}

	go func() { // the keyboard
		defer stop()
		buf := make([]byte, 16)
		for {
			n, err := s.Read(buf)
			if err != nil {
				return
			}
			in := string(buf[:n])
			switch {
			case in == " ":
				st.mu.Lock()
				x := st.pos
				st.plucks = append(st.plucks, stringEvent{Type: "pluck", Who: st.me, T: time.Now().UnixMilli(), X: x})
				st.mu.Unlock()
				send(map[string]any{"type": "pluck", "x": x, "y": 0.5, "force": 0.7, "pull": 0.5, "speed": 0.5, "width": 0.5, "sign": 1})
			case in == "\x1b[C" || in == "l":
				st.mu.Lock()
				st.pos = minf(1, st.pos+0.04)
				x := st.pos
				st.mu.Unlock()
				send(map[string]any{"type": "cursor", "x": x})
			case in == "\x1b[D" || in == "h":
				st.mu.Lock()
				st.pos = maxf(0, st.pos-0.04)
				x := st.pos
				st.mu.Unlock()
				send(map[string]any{"type": "cursor", "x": x})
			case in == "q" || in == "\x03" || in == "\x04":
				return
			}
		}
	}()

	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	limit := time.NewTimer(stringSessionMax)
	defer limit.Stop()
	for {
		select {
		case <-done:
			fmt.Fprint(s, "\r\n\r\n  left the string.\r\n")
			return
		case <-limit.C:
			fmt.Fprint(s, "\r\n\r\n  ten minutes: the string lets you go. come back any time.\r\n")
			return
		case <-ticker.C:
			fmt.Fprint(s, st.line())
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
