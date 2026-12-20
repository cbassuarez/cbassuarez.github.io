package main

import (
	"bytes"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/gliderlabs/ssh"
	"github.com/gorilla/websocket"
)

type playerSession struct {
	ssh.Session
	user, raw string
}

func (s playerSession) User() string       { return s.user }
func (s playerSession) RawCommand() string { return s.raw }

func TestBlogPlayerCommand(t *testing.T) {
	for _, tc := range []struct {
		user, raw string
		args      []string
		want      bool
	}{
		{"blog", "--player", []string{"--player"}, true},
		{"blog", "", nil, false},
		{"blog", "--player continue", []string{"--player", "continue"}, false},
		{"blog", "blog --player", []string{"--player"}, false},
		{"portfolio", "--player", []string{"--player"}, false},
		{"blog", "continue", []string{"continue"}, false},
	} {
		if got := blogPlayerCommand(playerSession{user: tc.user, raw: tc.raw}, tc.args); got != tc.want {
			t.Errorf("%q %q: got player=%v", tc.user, tc.raw, got)
		}
	}
}

func TestBlogLocalPlayer(t *testing.T) {
	hub, _ := soundTestHub(t)
	var events bytes.Buffer
	m := newBlogModel(nil, 86, 32)
	m.c = &Content{tenneySound: hub}
	m.walkPlayer = &events
	essay := &screen{kind: "doc", info: docLink{url: walkPage},
		blocks: []gemBlock{{kind: "text", text: "Essay"}, {kind: "title", text: "Notes"}}}
	m.push(essay)
	m.handle("[")
	m.handle("]")
	if m.walkRoom != nil || events.Len() != 0 || m.top() != essay {
		t.Fatal("seeking opened a player")
	}
	m.handle("p")
	r := m.walkRoom
	if r == nil || m.top() != essay || m.intent != nil || m.status == "" {
		t.Fatal("p did not start the local player in place")
	}
	open := "WALK_OPEN\t" + hub.machineID + "." + r.token + "\n"
	m.handle("p")
	m.handle("]")
	if events.String() != open || strings.Contains(strings.Join(m.fullFrame(), "\n"), r.token) {
		t.Fatal("pairing was duplicated, malformed or shown in the reader")
	}
	m.walkOpeningUntil = time.Now().Add(-time.Second)
	m.handle("p")
	if events.String() != open+open || m.walkRoom != r {
		t.Fatal("after a timeout, p must retry the existing room")
	}
	conn := walkDial(t, walkSocket(t, r), testWalkOrigin, http.StatusSwitchingProtocols)
	waitSoundListeners(t, r, 1)
	for _, control := range [][2]string{{"p", "toggle"}, {"[", "back"}, {"]", "ahead"}} {
		m.handle(control[0])
		conn.SetReadDeadline(time.Now().Add(2 * time.Second))
		kind, data, err := conn.ReadMessage()
		if err != nil || kind != websocket.TextMessage || string(data) != control[1] {
			t.Fatalf("key %q sent %q, %v", control[0], data, err)
		}
	}
	m.handle("n")
	m.handle("\x1b")
	if m.top() != essay || events.String() != open+open {
		t.Fatal("player controls or notes changed the pairing")
	}
	conn.Close()
	waitSoundListeners(t, r, 0)
	m.handle("[")
	if events.String() != open+open {
		t.Fatal("seek restarted a disconnected player")
	}
	m.handle("p")
	if events.String() != open+open+open || m.walkRoom != r {
		t.Fatal("p did not immediately reconnect the dropped player")
	}
	m.handle("\x1b")
	m.endWalk()
	if events.String() != open+open+open+"WALK_CLOSE\n" || !r.Ended() || m.walkRoom != nil || m.top().kind != "list" {
		t.Fatal("leaving the essay must send exactly one close and end the room")
	}
}
