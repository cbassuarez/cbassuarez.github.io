package main

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

const testWalkOrigin = "https://cbassuarez.com"

func walkSocket(t *testing.T, room *tenneySoundRoom) string {
	t.Helper()
	prefix := testWalkOrigin + "/blog/continue/#ssh="
	if room.walkURL() != prefix+room.hub.machineID+"."+room.token {
		t.Fatal("walk pairing belongs in the essay URL fragment")
	}
	return "ws" + strings.TrimPrefix(room.hub.publicBaseURL, "http") + "/walk/listen/" +
		strings.TrimPrefix(room.walkURL(), prefix)
}

func walkDial(t *testing.T, address, origin string, want int) *websocket.Conn {
	t.Helper()
	conn, resp, err := websocket.DefaultDialer.Dial(address, http.Header{"Origin": {origin}})
	if conn != nil {
		t.Cleanup(func() { conn.Close() })
	}
	if resp == nil || resp.StatusCode != want || (err == nil) != (want == http.StatusSwitchingProtocols) {
		t.Fatalf("expected HTTP %d for origin %q, got %v, %v", want, origin, resp, err)
	}
	return conn
}

func TestWalkPairing(t *testing.T) {
	hub, server := soundTestHub(t)
	walk, err := hub.newRoom(true)
	if err != nil {
		t.Fatal(err)
	}
	tenney, err := hub.NewRoom()
	if err != nil {
		t.Fatal(err)
	}
	ws := walkSocket(t, walk)
	for _, origin := range []string{"", "null", server.URL, "http://cbassuarez.com", testWalkOrigin + "/", testWalkOrigin + ".example"} {
		walkDial(t, ws, origin, http.StatusForbidden)
	}
	walkDial(t, strings.Replace(ws, walk.token, tenney.token, 1), testWalkOrigin, http.StatusGone)
	walkDial(t, soundTestURL(t, walk), server.URL, http.StatusGone)
	conn := walkDial(t, ws, testWalkOrigin, http.StatusSwitchingProtocols)
	waitSoundListeners(t, walk, 1)
	walkDial(t, ws, testWalkOrigin, http.StatusTooManyRequests)
	if walk.Play(soundTestWAV()) || walk.command("q") {
		t.Fatal("walk accepted an instrument note or an unrelated key")
	}
	if !walk.updateWalk(strings.NewReader("paused 87")) {
		t.Fatal("could not initialize the first listener’s clock")
	}
	// A binary frame, even one containing a valid progress message, cannot
	// control the reader. A new tab can pair after the previous one leaves.
	if err := conn.WriteMessage(websocket.BinaryMessage, []byte("playing 33")); err != nil {
		t.Fatal(err)
	}
	waitSoundListeners(t, walk, 0)
	walkDial(t, ws, testWalkOrigin, http.StatusSwitchingProtocols)
	waitSoundListeners(t, walk, 1)
	if !strings.Contains(walk.walkLabel(), "connecting") {
		t.Fatal("stale playback progress survived reconnection")
	}
}

func TestWalkProgress(t *testing.T) {
	r := &tenneySoundRoom{walk: true}
	for _, state := range []string{"listen", "loading", "playing", "paused", "waiting", "blocked", "ended"} {
		if !r.updateWalk(strings.NewReader(state+" 992")) || r.progress != (walkProgress{state, 992}) {
			t.Fatalf("missing progress for %q", state)
		}
	}
	for _, msg := range []string{"", "q 0", "playing", "paused -1", "playing 993", "playing 0.5",
		"playing 1\n", "playing 1 2", "\x1b[2J 0", "paused " + strings.Repeat("0", 25)} {
		if r.updateWalk(strings.NewReader(msg)) || r.progress != (walkProgress{"ended", 992}) {
			t.Fatalf("invalid progress %q changed the clock", msg)
		}
	}
}

func TestWalkReturnsToPlaceWhenPlaying(t *testing.T) {
	hub, _ := soundTestHub(t)
	m := newLetterModel(FallbackLetter, 80, 24)
	m.c = &Content{tenneySound: hub}
	m.push(blogIndexScreen(nil))
	essay := &screen{kind: "doc", info: docLink{url: walkPage}, blocks: []gemBlock{
		{kind: "text", text: strings.Repeat("Walk another block. ", 300)},
	}}
	m.push(essay)
	m.handle(" ")
	scroll := essay.scroll
	m.handle("p")
	defer m.endWalk()
	r := m.walkRoom
	r.updateWalk(strings.NewReader("playing 1"))
	m.tick(0)
	if scroll == 0 || m.top().kind != "walk" {
		t.Fatal("a stale clock without a listener closed the pairing screen")
	}
	walkDial(t, walkSocket(t, r), testWalkOrigin, http.StatusSwitchingProtocols)
	waitSoundListeners(t, r, 1)
	for _, state := range []string{"listen", "loading", "waiting", "blocked", "paused"} {
		r.updateWalk(strings.NewReader(state + " 0"))
		m.tick(0)
		if m.top().kind != "walk" {
			t.Fatalf("closed the pairing screen on %s", state)
		}
	}
	m.status = "Copied"
	r.updateWalk(strings.NewReader("playing 0"))
	if !m.tick(0) || m.top() != essay || essay.scroll != scroll || m.status != "" {
		t.Fatal("playback should restore the exact reading position")
	}
	m.push(&screen{kind: "doc", title: "notes"})
	m.tick(0)
	if m.top().title != "notes" {
		t.Fatal("a playing clock dismissed another screen")
	}
}

func TestWalkReaderSession(t *testing.T) {
	hub, _ := soundTestHub(t)
	m := newBlogModel(nil, 86, 32)
	m.c = &Content{tenneySound: hub}
	essay := &screen{kind: "doc", info: docLink{url: walkPage},
		blocks: []gemBlock{{kind: "text", text: "Essay"}, {kind: "title", text: "Notes"}}}
	m.push(essay)
	m.handle("p")
	r := m.walkRoom
	if m.top().kind != "walk" || r == nil {
		t.Fatal("p did not offer a pairing link")
	}
	ws := walkSocket(t, r)
	m.handle("y")
	if m.intent == nil || m.intent.kind != "copy" || m.intent.text != r.walkURL() {
		t.Fatal("copy omitted the reader’s pairing link")
	}
	m.handle("\x1b")
	m.handle("n")
	m.handle("\x1b")
	if m.top() != essay || m.walkRoom != r || r.Ended() {
		t.Fatal("returning from pairing or notes ended the walk")
	}
	conn := walkDial(t, ws, testWalkOrigin, http.StatusSwitchingProtocols)
	waitSoundListeners(t, r, 1)
	if err := conn.WriteMessage(websocket.TextMessage, []byte("playing 560")); err != nil {
		t.Fatal(err)
	}
	until := time.Now().Add(2 * time.Second)
	for !strings.Contains(r.walkLabel(), "9:20") && time.Now().Before(until) {
		time.Sleep(time.Millisecond)
	}
	if !m.tick(0) || !strings.Contains(strings.Join(m.fullFrame(), "\n"), "9:20") {
		t.Fatal("reader did not display progress from its player")
	}
	for _, control := range [][2]string{{"p", "toggle"}, {"[", "back"}, {"]", "ahead"}} {
		m.handle(control[0])
		conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		kind, data, err := conn.ReadMessage()
		if err != nil || kind != websocket.TextMessage || string(data) != control[1] {
			t.Fatalf("key %q sent %q, %v", control[0], data, err)
		}
	}
	m.handle("\x1b")
	if m.top().kind != "list" || m.walkRoom != nil || !r.Ended() || r.Listeners() != 0 {
		t.Fatal("leaving the essay kept the walk open")
	}
	if _, _, err := conn.ReadMessage(); !websocket.IsCloseError(err, websocket.CloseNormalClosure) {
		t.Fatalf("player did not receive a normal close: %v", err)
	}
	walkDial(t, ws, testWalkOrigin, http.StatusGone)
	m.push(essay)
	m.handle("p")
	if m.walkRoom == nil || m.walkRoom.token == r.token {
		t.Fatal("the next visit must get a fresh pairing link")
	}
	m.endWalk()
}
