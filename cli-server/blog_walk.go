package main

import (
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
)

const (
	walkPage = blogURL + "continue/"
	walkPath = "/walk/listen/"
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
	return walkPage + "#ssh=" + r.hub.machineID + "." + r.token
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

func (r *tenneySoundRoom) walkLabel() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || len(r.clients) == 0 {
		return "p reconnect · 16:32"
	}
	where := r.progress.at
	action := map[string]string{
		"listen": "Click Listen in the browser", "loading": "loading",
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
		m.walkRoom.Close()
		m.walkRoom = nil
		m.lastWalk = ""
	}
}

func (m *tuiModel) controlWalk(key string) {
	if m.walkRoom != nil && m.walkRoom.command(key) {
		return
	}
	if m.walkRoom == nil || m.walkRoom.Ended() {
		if m.c == nil || m.c.tenneySound == nil {
			m.open(docLink{kind: linkWeb, url: walkPage, target: walkPage, label: "Jean Rondeau and the Bowery"})
			return
		}
		r, err := m.c.tenneySound.newRoom(true)
		if err != nil {
			m.status = "Sound is busy. Press w for the web edition."
			return
		}
		m.walkRoom = r
	}
	if m.top().kind != "walk" {
		m.push(&screen{kind: "walk", accent: mtaBlue})
	}
}

func (m *tuiModel) walkContent() ([]string, string, string) {
	w := m.contentW()
	url := m.walkRoom.walkURL()
	out := []string{chip(clip("16:32 · the Bowery", w-2), mtaBlue), ""}
	add := func(txt string) { out = append(out, wrapWords(txt, w, "", "")...) }
	out = append(out, link(url, sgrUnder+clip("Open the sound walk ↗", w)+sgrReset))
	if m.walkRoom.Listeners() == 0 {
		add("Open this link and click Listen. Keep the player visible beside your terminal.")
	} else {
		add(m.walkRoom.walkLabel())
	}
	out = append(out, "")
	for _, row := range hardWrap(url, w) {
		out = append(out, link(url, row))
	}
	out = append(out, "")
	add("Esc returns to the text. Press p to pause or resume, [ or ] to skip 15 seconds.")
	out = append(out, "")
	add("For the street alone, in another terminal")
	out = append(out, hardWrap(streetPipe, w)...)
	keys := "y copy link · esc read · p play/pause · q quit"
	if w < 48 {
		keys = "y copy · esc read"
	}
	return out, keys, ""
}
