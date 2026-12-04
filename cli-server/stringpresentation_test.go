package main

import (
	"bytes"
	"io"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	sshserver "github.com/gliderlabs/ssh"
	"github.com/gorilla/websocket"
	gossh "golang.org/x/crypto/ssh"
)

func TestStringNativeFrameFitsResizeAndIdleIsSilent(t *testing.T) {
	now := time.Unix(1700000000, 0)
	st := &stringState{pos: .75, joined: true}
	for _, size := range [][2]int{{120, 40}, {80, 24}, {40, 12}, {24, 10}, {12, 6}, {1, 1}} {
		frame := st.frame(size[0], size[1], now, true)
		if len(frame) != size[1] {
			t.Fatalf("%v: got %d rows", size, len(frame))
		}
		for row, line := range frame {
			if n := visibleWidth(line); n > size[0] {
				t.Errorf("%v row%d: %d columns", size, row, n)
			}
		}
	}
	var output bytes.Buffer
	sw := &screenWriter{w: &output}
	sw.draw(st.frame(80, 24, now, true))
	output.Reset()
	sw.draw(st.frame(80, 24, now.Add(time.Second), true))
	if output.Len() != 0 {
		t.Fatalf("an idle frame transmitted decoration: %q", output.String())
	}
	body := strings.Join(st.frame(80, 24, now, true), "\n")
	for _, want := range []string{"Configure sound", "shared browser lobby", "does not confirm anyone heard", "q/esc return"} {
		if !strings.Contains(body, want) {
			t.Errorf("normal frame does not explain %q", want)
		}
	}
}

// This exercises real SSH keys/window-change messages and real WebSocket
// events, independently of the pure frame tests above.
func TestStringLiveTransportPluckResizeAndReturn(t *testing.T) {
	upgrader := websocket.Upgrader{}
	messages := make(chan stringEvent, 16)
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.WriteJSON(stringEvent{Type: "hello", Who: "this-connection"})
		for {
			var event stringEvent
			if conn.ReadJSON(&event) != nil {
				return
			}
			messages <- event
			if event.Type == "pluck" {
				_ = conn.WriteJSON(stringEvent{Type: "pluck", Who: "another-connection", X: .8})
			}
		}
	}))
	defer worker.Close()
	c := NewContent(worker.URL, "", "", "")
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	result := make(chan string, 1)
	server := &sshserver.Server{Handler: func(s sshserver.Session) {
		result <- playString(s, c, Visitor{Surface: "ssh"}, startKeys(s))
	}}
	go server.Serve(listener)
	defer server.Close()
	client, err := gossh.Dial("tcp", listener.Addr().String(), &gossh.ClientConfig{
		User: "reader", HostKeyCallback: gossh.InsecureIgnoreHostKey(), Timeout: 3 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	session, err := client.NewSession()
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	in, _ := session.StdinPipe()
	out, _ := session.StdoutPipe()
	if err := session.RequestPty("xterm-256color", 24, 80, gossh.TerminalModes{gossh.ECHO: 0}); err != nil {
		t.Fatal(err)
	}
	chunks := make(chan string, 32)
	go func() {
		defer close(chunks)
		buf := make([]byte, 4096)
		for {
			n, err := out.Read(buf)
			if n > 0 {
				chunks <- string(buf[:n])
			}
			if err != nil {
				return
			}
		}
	}()
	if err := session.Shell(); err != nil {
		t.Fatal(err)
	}
	var seen strings.Builder
	expect := func(want string) {
		t.Helper()
		deadline := time.NewTimer(3 * time.Second)
		defer deadline.Stop()
		for !strings.Contains(seen.String(), want) {
			select {
			case chunk, ok := <-chunks:
				if !ok {
					t.Fatalf("SSH ended before %q: %q", want, seen.String())
				}
				seen.WriteString(chunk)
			case <-deadline.C:
				t.Fatalf("waiting for %q: %q", want, seen.String())
			}
		}
	}
	expect("0 sent here · 0 received")
	select {
	case event := <-messages:
		if event.Type != "cursor" || event.X != .5 {
			t.Fatalf("initial shared cursor: %+v", event)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("String did not send its initial cursor")
	}
	_, _ = io.WriteString(in, "\x1b[C")
	select {
	case event := <-messages:
		if event.Type != "cursor" {
			t.Fatalf("arrow triggered a note instead of cursor movement: %+v", event)
		}
		interval := 1200 * math.Log2(math.Pow(1046.5/41.2, event.X-.5))
		if math.Abs(interval-5) > 1e-8 {
			t.Fatalf("first native SSH arrow moved%.9fcents instead of5", interval)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("native SSH arrow did not reach the shared lobby")
	}
	expect("50.09% position")
	select {
	case event := <-messages:
		t.Fatalf("arrow emitted an extra event: %+v", event)
	case <-time.After(40 * time.Millisecond):
	}
	_, _ = io.WriteString(in, " ")
	expect("1 sent here · 1 received")
	seen.Reset()
	if err := session.WindowChange(12, 40); err != nil {
		t.Fatal(err)
	}
	expect("Configure sound")
	_, _ = io.WriteString(in, "q")
	expect("\x1b[?25h\x1b[?1049l")
	select {
	case reason := <-result:
		if reason != "" {
			t.Fatalf("deliberate exit returned failure: %q", reason)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("String did not return after q")
	}
	if err := session.Wait(); err != nil {
		t.Fatal(err)
	}
}

func TestStringMarksAreBoundedAndDistinguishLocalFromReceived(t *testing.T) {
	now := time.Unix(1700000000, 0)
	st := &stringState{pos: .5}
	st.note(stringEvent{Type: "hello", Who: "same-key", Plucks: []stringEvent{{Type: "pluck", Who: "past", X: .3}}}, now)
	if st.received != 0 || len(st.plucks) != 0 {
		t.Fatal("historical hello plucks must not appear as current activity")
	}
	st.addPluck(.2, now, true)
	// Another connection can have the same room identity. An incoming event
	// still differs from this terminal's successful socket write.
	st.note(stringEvent{Type: "pluck", Who: "same-key", X: .8}, now)
	wave := strings.Join(stringWave(st.plucks, 40, now), "\n")
	if !strings.Contains(wave, "*") || !strings.Contains(wave, "o") || st.received != 1 {
		t.Fatalf("local/received activity was conflated: %q", wave)
	}
	st.note(stringEvent{Type: "pluck", Who: "invalid", X: math.Inf(1)}, now)
	st.note(stringEvent{Type: "pluck", Who: "invalid", X: -50}, now)
	st.note(stringEvent{Type: "pluck", Who: "invalid", X: 50}, now)
	for i := 0; i < 100; i++ {
		st.addPluck(.5, now, false)
	}
	if len(st.plucks) != stringPluckMax {
		t.Fatal("activity buffer must stay bounded")
	}
	st.prune(now.Add(stringShowFor))
	if len(st.plucks) != 0 {
		t.Fatal("pluck motion must end")
	}
	idle := strings.Join(stringWave(st.plucks, 40, now.Add(stringShowFor)), "\n")
	if strings.ContainsAny(idle, "*o·") {
		t.Fatalf("expired activity still animates: %q", idle)
	}
	st.note(stringEvent{Type: "join", Who: "visitor"}, now)
	st.note(stringEvent{Type: "leave", Who: "visitor"}, now)
	if _, exists := st.seen["visitor"]; exists {
		t.Fatal("a departed peer should not stay in recent activity")
	}
}
