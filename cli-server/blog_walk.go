package main

import (
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	walkPage        = blogURL + "continue/"
	walkPath        = "/walk/listen/"
	localPlayerKeys = "p pause/resume · [ ] ±15s · esc back"
)

// Only elapsed seconds and the player's state travel back from the page.
// Never interpret a browser message as a key or display arbitrary text.
type walkProgress struct {
	state string
	at    int
}

func walkOrigin(req *http.Request) bool {
	return req.Header.Get("Origin") == "https://cbassuarez.com"
}

func (r *tenneySoundRoom) walkURL() string {
	return walkPage + "#ssh=" + r.walkKey()
}

func (r *tenneySoundRoom) walkKey() string {
	return r.hub.machineID + "." + r.token
}

// The hub clears progress when a listener attaches. Even a very short
// connection therefore lets the reader immediately reopen a dropped player.
func (r *tenneySoundRoom) requestPlayer(retryAt time.Time) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || len(r.clients) != 0 || r.pending != 0 ||
		(r.progress.state == "opening" && time.Now().Before(retryAt)) {
		return false
	}
	r.progress = walkProgress{state: "opening"}
	return true
}

func (r *tenneySoundRoom) updateWalk(reader io.Reader) bool {
	b, err := io.ReadAll(io.LimitReader(reader, 32))
	if err != nil || len(b) >= 32 {
		return false
	}
	state, sec, ok := strings.Cut(string(b), " ")
	at, err := strconv.Atoi(sec)
	if !ok || err != nil || at < 0 || at > 992 {
		return false
	}
	switch state {
	case "listen", "loading", "playing", "paused", "waiting", "ended", "blocked":
	default:
		return false
	}
	r.mu.Lock()
	r.progress = walkProgress{state, at}
	r.mu.Unlock()
	return true
}

func (r *tenneySoundRoom) walkPlaying() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return !r.closed && len(r.clients) > 0 && r.progress.state == "playing"
}

func (r *tenneySoundRoom) walkLabel() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || len(r.clients) == 0 {
		if !r.closed && r.progress.state == "opening" {
			return "Opening local player · p retry"
		}
		return "p reconnect · 16:32"
	}
	where := r.progress.at
	action := map[string]string{
		"listen": "Choose Listen in the player", "loading": "loading",
		"playing": "p pause", "paused": "p resume", "waiting": "buffering",
		"ended": "p replay", "blocked": "Check the player",
	}[r.progress.state]
	if action == "" {
		return "connecting…"
	}
	return fmt.Sprintf("%s · %d:%02d / 16:32 · [ ] ±15s", action, where/60, where%60)
}

func (r *tenneySoundRoom) command(key string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.walk || r.closed {
		return false
	}
	command := map[string]string{"p": "toggle", "[": "back", "]": "ahead"}[key]
	if command == "" {
		return false
	}
	for c := range r.clients {
		select {
		case c.notes <- []byte(command):
		default: // coalesce repeats while the socket is busy
		}
		return true
	}
	return false
}

func (m *tuiModel) endWalk() {
	if m.walkRoom != nil {
		if m.walkPlayer != nil {
			_, _ = io.WriteString(m.walkPlayer, "WALK_CLOSE\n")
			m.walkOpeningUntil = time.Time{}
		}
		m.walkRoom.Close()
		m.walkRoom = nil
		m.lastWalk = ""
	}
}

func (m *tuiModel) controlWalk(key string) {
	if m.walkRoom != nil && m.walkRoom.command(key) {
		return
	}
	if m.walkPlayer != nil && key != "p" {
		m.status = localPlayerKeys
		if m.walkRoom == nil {
			m.status = "Press p to connect the local player."
		}
		return
	}
	if m.walkRoom == nil || m.walkRoom.Ended() {
		if m.c == nil || m.c.tenneySound == nil {
			if m.walkPlayer != nil {
				m.status = "Sound unavailable. Press p to retry."
				return
			}
			m.open(docLink{kind: linkWeb, url: walkPage, target: walkPage, label: "Jean Rondeau and the Bowery"})
			return
		}
		r, err := m.c.tenneySound.newRoom(true)
		if err != nil {
			m.status = "Sound is busy. Press w for the web edition."
			if m.walkPlayer != nil {
				m.status = "Sound is busy. Press p to retry."
			}
			return
		}
		m.walkRoom = r
		if m.top().kind == "walk" {
			m.top().note = nil // An expired room's code belongs to the old link.
		}
	}
	if m.walkPlayer != nil {
		// The header tracks asynchronous progress. Keep the footer useful
		// after the listener connects even if the reader presses p twice.
		m.status = localPlayerKeys
		if !m.walkRoom.requestPlayer(m.walkOpeningUntil) {
			return
		}
		if _, err := io.WriteString(m.walkPlayer, "WALK_OPEN\t"+m.walkRoom.walkKey()+"\n"); err != nil {
			m.walkRoom.Close()
			m.walkRoom = nil
			m.status = "Couldn’t reach the local player. Press p to retry."
			return
		}
		m.walkOpeningUntil = time.Now().Add(5 * time.Second)
		return
	}
	if m.top().kind != "walk" {
		m.push(&screen{kind: "walk", accent: mtaBlue})
	}
}

// Use the full height here so the QR code, including its quiet zone, fits
// beside the link in an ordinary 80×24 terminal. Never crop a code.
func (m *tuiModel) walkFrame() []string {
	room, s := m.walkRoom, m.top()
	w, h := m.width(), m.height()
	paired := room.Listeners() > 0
	var qr []string
	if !paired && w >= 74 && h >= 23 {
		if s.note == nil {
			s.note = room.walkQR()
		}
		if len(s.note) > 0 && len(s.note) <= h && visibleWidth(s.note[0])+29 <= w {
			qr = s.note
			w -= visibleWidth(qr[0]) + 1
		}
	}
	width := min(61, w-4)
	var lines []string
	add := func(txt string) { lines = append(lines, wrapWords(txt, width, "", "")...) }
	if h >= 15 {
		lines = append(lines, chip(clip("16:32 · the Bowery", width-2), mtaBlue), "")
	}
	keys := "esc read"
	if paired {
		add("Player connected")
		lines = append(lines, "")
		add(room.walkLabel())
	} else {
		url := room.walkURL()
		lines = append(lines, link(url, sgrUnder+clip("Open the sound walk ↗", width)+sgrReset))
		add("Ctrl-click or ⌘-click the link.")
		if qr != nil {
			add("Or scan with your phone.")
		}
		keys = "y copy · esc read"
	}
	if !paired {
		lines = append(lines, "")
		add("Choose Listen and keep the player visible.")
	}
	if h >= 15 {
		lines = append(lines, "")
		add("The essay returns when the walk starts.")
	}
	if !paired && qr == nil {
		url := room.walkURL()
		rows := hardWrap(url, width)
		if len(lines)+len(rows)+3 <= h {
			lines = append(lines, "")
			for _, row := range rows {
				lines = append(lines, link(url, row))
			}
		}
	}
	if m.status != "" {
		keys = m.status
	}
	frame := make([]string, h)
	start := max(0, (h-len(lines)-2)/2)
	for i, line := range lines[:min(len(lines), h-1)] {
		frame[start+i] = "  " + line
	}
	frame[h-1] = "  " + clip(keys, width)
	for i, row := range qr {
		y := (h-len(qr))/2 + i
		frame[y] = padTo(frame[y], w) + row
	}
	return frame
}
