package main

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func soundTestHub(t *testing.T) (*tenneySoundHub, *httptest.Server) {
	t.Helper()
	hub := newTenneySoundHub("", "")
	server := httptest.NewServer(hub)
	hub.publicBaseURL = server.URL
	t.Cleanup(func() { hub.Close(); server.Close() })
	return hub, server
}

func soundTestURL(t *testing.T, room *tenneySoundRoom) string {
	t.Helper()
	u, err := url.Parse(room.URL())
	if err != nil {
		t.Fatal(err)
	}
	return "ws://" + u.Host + "/tenney/listen/" + u.Fragment
}

func soundTestConnect(t *testing.T, room *tenneySoundRoom, origin string) *websocket.Conn {
	t.Helper()
	conn, _, err := websocket.DefaultDialer.Dial(soundTestURL(t, room), http.Header{"Origin": []string{origin}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

func waitSoundListeners(t *testing.T, room *tenneySoundRoom, count int) {
	t.Helper()
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if room.Listeners() == count {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatalf("got %d listeners, want %d", room.Listeners(), count)
}

func soundTestWAV() []byte {
	// A bounded RIFF/WAVE fixture; transport must preserve its bytes exactly.
	wav := make([]byte, 48)
	copy(wav, "RIFF")
	copy(wav[8:], "WAVE")
	copy(wav[36:], "data")
	wav[44], wav[45], wav[46], wav[47] = 10, 13, 0, 255
	return wav
}

func TestTenneySoundWAVTransportAndVisitEnd(t *testing.T) {
	hub, server := soundTestHub(t)
	room, err := hub.NewRoom()
	if err != nil {
		t.Fatal(err)
	}
	if room.Play(soundTestWAV()) {
		t.Fatal("reported playback without an enabled sound tab")
	}
	conn := soundTestConnect(t, room, server.URL)
	waitSoundListeners(t, room, 1)
	wav := soundTestWAV()
	if !room.Play(wav) {
		t.Fatal("connected sound tab was not offered a note")
	}
	conn.SetReadDeadline(time.Now().Add(time.Second))
	kind, body, err := conn.ReadMessage()
	if err != nil {
		t.Fatal(err)
	}
	if kind != websocket.BinaryMessage || !bytes.Equal(body, wav) {
		t.Fatalf("WAV changed during transport: %x", body)
	}
	room.Close()
	if !room.Ended() {
		t.Fatal("ended visit was not marked ended")
	}
	_, _, err = conn.ReadMessage()
	if !websocket.IsCloseError(err, websocket.CloseNormalClosure) {
		t.Fatalf("visit end should close the sound tab normally: %v", err)
	}
	if room.Play(wav) || room.Listeners() != 0 {
		t.Fatal("ended room still accepts playback")
	}
	_, resp, err := websocket.DefaultDialer.Dial(soundTestURL(t, room), http.Header{"Origin": []string{server.URL}})
	if err == nil || resp == nil || resp.StatusCode != http.StatusGone {
		t.Fatalf("ended room reconnect: response=%v err=%v", resp, err)
	}
	room.Close() // Idempotent cleanup from session and application shutdown.
}

func TestTenneySoundRejectsOtherOriginsAndBoundsSubscribers(t *testing.T) {
	hub, server := soundTestHub(t)
	room, _ := hub.NewRoom()
	for _, origin := range []string{"", "https://elsewhere.example", server.URL + "/path", "null"} {
		_, resp, err := websocket.DefaultDialer.Dial(soundTestURL(t, room), http.Header{"Origin": []string{origin}})
		if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
			t.Fatalf("origin %q was accepted: response=%v err=%v", origin, resp, err)
		}
	}
	first := soundTestConnect(t, room, server.URL)
	second := soundTestConnect(t, room, server.URL)
	waitSoundListeners(t, room, 2)
	_, resp, err := websocket.DefaultDialer.Dial(soundTestURL(t, room), http.Header{"Origin": []string{server.URL}})
	if err == nil || resp == nil || resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("unbounded listener count: response=%v err=%v", resp, err)
	}
	first.Close()
	waitSoundListeners(t, room, 1)
	second.Close()
	waitSoundListeners(t, room, 0)
	if room.Play(soundTestWAV()) {
		t.Fatal("disconnected subscribers still receive notes")
	}
}

func TestTenneySoundRoomLimitSecretsAndInputBounds(t *testing.T) {
	hub := newTenneySoundHub("https://cbassuarez-cli.fly.dev", "080079df09dd38")
	defer hub.Close()
	rooms := make([]*tenneySoundRoom, 0, tenneySoundMaxRooms)
	seen := map[string]bool{}
	for i := 0; i < tenneySoundMaxRooms; i++ {
		room, err := hub.NewRoom()
		if err != nil {
			t.Fatal(err)
		}
		if !tenneyTokenPattern.MatchString(room.token) || seen[room.token] {
			t.Fatal("pairing secret is malformed or reused")
		}
		seen[room.token] = true
		rooms = append(rooms, room)
		if !strings.Contains(room.URL(), "/tenney/#080079df09dd38.") {
			t.Fatal("pairing secret must live in the fragment")
		}
	}
	if _, err := hub.NewRoom(); err == nil {
		t.Fatal("unbounded active rooms")
	}
	rooms[0].Close()
	if _, err := hub.NewRoom(); err != nil {
		t.Fatal("closed room did not release capacity")
	}
	if rooms[1].Play(nil) || rooms[1].Play(make([]byte, tenneySoundMaxWAV+1)) {
		t.Fatal("invalid/unbounded note accepted")
	}
	hub.Close()
	if _, err := hub.NewRoom(); err == nil {
		t.Fatal("closed hub accepts new visits")
	}
}

func TestTenneySoundReplayPrecedesWebSocketUpgrade(t *testing.T) {
	hub := newTenneySoundHub("https://cbassuarez-cli.fly.dev", "080079df09dd38")
	defer hub.Close()
	path := "/tenney/listen/918576bd2d5138." + strings.Repeat("a", 64)
	request := httptest.NewRequest(http.MethodGet, "https://cbassuarez-cli.fly.dev"+path, nil)
	request.Header.Set("Origin", "https://cbassuarez-cli.fly.dev")
	request.Header.Set("Upgrade", "websocket")
	response := httptest.NewRecorder()
	hub.ServeHTTP(response, request)
	if response.Code != http.StatusTemporaryRedirect || response.Header().Get("fly-replay") != "instance=918576bd2d5138" {
		t.Fatalf("request not replayed to SSH owner: %d %v", response.Code, response.Header())
	}
	if response.Header().Get("Upgrade") != "" {
		t.Fatal("wrong machine attempted WebSocket upgrade before replay")
	}
	for _, bad := range []string{"elsewhere", "080079df09dd38", "instance=bad", "../../bad"} {
		request = httptest.NewRequest(http.MethodGet, "https://cbassuarez-cli.fly.dev/tenney/listen/"+bad+"."+strings.Repeat("a", 64), nil)
		request.Header.Set("Origin", "https://cbassuarez-cli.fly.dev")
		response = httptest.NewRecorder()
		hub.ServeHTTP(response, request)
		if response.Code != http.StatusGone || response.Header().Get("fly-replay") != "" {
			t.Fatalf("invalid/expired route %q was replayed or accepted", bad)
		}
	}
}

func TestTenneySoundNativeHTMLAndPolicy(t *testing.T) {
	hub, server := soundTestHub(t)
	room, _ := hub.NewRoom()
	health, err := http.Get(server.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	health.Body.Close()
	if health.StatusCode != http.StatusOK {
		t.Fatal("Fly health probe is unavailable")
	}
	response, err := http.Get(server.URL + "/tenney/")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK || !strings.Contains(string(body), "Enable sound") {
		t.Fatal("sound page is unavailable")
	}
	if strings.Contains(string(body), room.token) {
		t.Fatal("private visit secret leaked into shared page")
	}
	if response.Header.Get("Referrer-Policy") != "no-referrer" || response.Header.Get("Cache-Control") != "no-store" {
		t.Fatal("temporary pairing page can leak or cache its address")
	}
	if !strings.Contains(response.Header.Get("Content-Security-Policy"), "connect-src 'self'") || !strings.Contains(response.Header.Get("Content-Security-Policy"), "script-src 'sha256-") {
		t.Fatal("companion page is missing its restrictive policy")
	}
	if !strings.Contains(response.Header.Get("Content-Security-Policy"), "ws://"+strings.TrimPrefix(server.URL, "http://")) {
		t.Fatal("local WebSocket origin must be explicit for browser CSP compatibility")
	}
	if !strings.Contains(tenneySoundCSP("https://cbassuarez-cli.fly.dev"), "wss://cbassuarez-cli.fly.dev") {
		t.Fatal("production WebSocket origin must be explicit")
	}
	if strings.Contains(string(body), "<style") || strings.Contains(string(body), "style=") {
		t.Fatal("native HTML companion gained decorative CSS")
	}
}
