package main

import (
	"encoding/binary"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestTenneyDemoKeysReachBrowserAsRealAudio(t *testing.T) {
	hub := newTenneySoundHub("", "local")
	defer hub.Close()
	server := httptest.NewServer(hub)
	defer server.Close()
	hub.publicBaseURL = server.URL
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 100, 36)
	m.c = &Content{tenneySound: hub}
	m.browserOpener = true
	m.openProject(sectionIndex(m, "Tenney"))
	m.handle("\r")
	if m.top().kind != "tenney-demo" || m.tenneyRoom != nil {
		t.Fatal("Tenney's first portfolio action must open the playable demo")
	}
	if strings.Contains(strings.Join(m.frame(), "\n"), "/tenney/#") {
		t.Fatal("entering Tenney must not create or show a browser sound link")
	}
	m.handle(" ")
	if !strings.Contains(m.status, "enable sound") {
		t.Fatalf("a silent connection needs an explicit next step: %q", m.status)
	}
	m.handle("s")
	if m.top().kind != "tenney-demo" || m.tenneyRoom == nil || m.intent == nil || m.intent.kind != "open-browser" {
		t.Fatal("Configure must request the browser without adding a terminal screen")
	}
	m.intent = nil
	address := "ws" + strings.TrimPrefix(server.URL, "http") + "/tenney/listen/local." + m.tenneyRoom.token
	conn, _, err := websocket.DefaultDialer.Dial(address, http.Header{"Origin": []string{server.URL}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	deadline := time.Now().Add(time.Second)
	for m.tenneyRoom.Listeners() == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	m.handle("\x1b[A") // source-derived 5/4, 275 Hz at the 220 Hz root
	d := m.top().tool.(*tenneyDemo)
	if d.ratio().String() != "5/4" || math.Abs(d.ratio().Frequency(d.root(), 0)-275) > 1e-8 {
		t.Fatal("up must select the pure major third")
	}
	_ = conn.SetReadDeadline(time.Now().Add(time.Second))
	kind, wav, err := conn.ReadMessage()
	if err != nil {
		t.Fatal(err)
	}
	if kind != websocket.BinaryMessage || len(wav) < 100 || string(wav[:4]) != "RIFF" || string(wav[8:12]) != "WAVE" {
		t.Fatal("terminal input must reach the sound tab as a decodable WAV")
	}
	var energy float64
	for i := 44; i+1 < len(wav); i += 2 {
		sample := float64(int16(binary.LittleEndian.Uint16(wav[i:i+2]))) / 32768
		energy += sample * sample
	}
	if energy < 1 {
		t.Fatal("the browser received silence")
	}
	m.tenneyRoom.Close()
	if !m.tenneyRoom.Ended() {
		t.Fatal("a closed visit must invalidate its sound connection")
	}
	openTenneySoundConfig(m)
	if m.tenneyRoom.Ended() {
		t.Fatal("reopening the demo after expiry needs a fresh sound link")
	}
}

func TestTenneyDemoGeometryAndBounds(t *testing.T) {
	p, c := loadPortfolio(t)
	hub := newTenneySoundHub("https://cbassuarez-cli.fly.dev", "local")
	defer hub.Close()
	for _, size := range [][2]int{{24, 10}, {60, 20}, {80, 24}, {120, 40}, {200, 60}} {
		m := newTUIModel(p, c, size[0], size[1])
		m.c = &Content{tenneySound: hub}
		m.browserOpener = true
		m.openProject(sectionIndex(m, "Tenney"))
		if m.tenneyRoom != nil {
			t.Fatal("opening the Tenney object must not configure sound")
		}
		openTenneyDemo(m)
		m.handle("s")
		checkFrame(t, m, "Tenney sound configuration")
		room := m.tenneyRoom
		m.handle("s")
		if m.tenneyRoom != room {
			t.Fatal("reopening configuration must preserve the current paired tab")
		}
		for _, key := range []string{"\x1b[C", "\x1b[A", "+", "c", "e", " ", "r"} {
			m.handle(key)
			checkFrame(t, m, "Tenney demo")
		}
		for i := 0; i < 10; i++ {
			m.handle("\x1b[C")
			m.handle("\x1b[A")
			m.handle("+")
		}
		d := m.top().tool.(*tenneyDemo)
		if d.x != 2 || d.y != 1 || d.octave != 1 {
			t.Fatalf("lattice and register must remain bounded: %+v", d)
		}
		m.handle("\x1b")
		if m.top().kind != "list" {
			t.Fatal("Escape returns to Tenney's portfolio menu")
		}
	}
}

func TestTenneyObjectHasSelectableSoundConfiguration(t *testing.T) {
	p, c := loadPortfolio(t)
	hub := newTenneySoundHub("https://cbassuarez-cli.fly.dev", "local")
	defer hub.Close()
	m := newTUIModel(p, c, 100, 36)
	m.c = &Content{tenneySound: hub}
	m.browserOpener = true
	m.openProject(sectionIndex(m, "Tenney"))
	s := m.top()
	now := time.Now()
	m.clock = func() time.Time { return now }
	s.shownAt = now
	for i, item := range s.items {
		if item.link != nil && item.link.target == "tool:tenney/configure" {
			for s.sel < i {
				m.handle("\x1b[B")
			}
			m.handle("\r")
			if m.top() != s || m.tenneyRoom == nil || m.intent == nil || m.intent.kind != "open-browser" || len(m.stack) != 2 {
				t.Fatal("Enter on Configure must request the browser and remain on Tenney's existing menu")
			}
			return
		}
	}
	t.Fatal("Tenney needs its own configure sound menu selection")
}

func TestTenneyHasNoFallbackConfigurationLayer(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 100, 36)
	m.openProject(sectionIndex(m, "Tenney"))
	menu := m.top()
	openTenneySoundConfig(m)
	if m.top() != menu || len(m.stack) != 2 || m.tenneyRoom != nil || m.intent != nil {
		t.Fatal("an unsupported plain SSH connection must not open a fallback menu or create a sound room")
	}
	if toolFrames["tenney-config"] != nil || keyHandlers["tenney-config"] != nil {
		t.Fatal("the old fallback configuration layer must not be registered")
	}
}
