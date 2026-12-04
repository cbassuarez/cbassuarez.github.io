package main

import (
	"bufio"
	"encoding/json"
	"io"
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

func TestStringSocketIdentityIsPerVisitAndSignedWithItsSourceQuery(t *testing.T) {
	a, err := stringSocketHTTPURL("https://seb-feed.cbassuarez.workers.dev/")
	if err != nil {
		t.Fatal(err)
	}
	b, err := stringSocketHTTPURL("https://seb-feed.cbassuarez.workers.dev")
	if err != nil {
		t.Fatal(err)
	}
	if a.Path != "/api/string/socket" || a.Query().Get("source") != "ssh" {
		t.Fatalf("wrong shared lobby endpoint: %s", a)
	}
	if len(a.Query().Get("who")) != 12 || a.Query().Get("who") == b.Query().Get("who") {
		t.Fatal("SSH visitors must not share one Fly-IP string identity")
	}
	for _, bad := range []string{"file:///etc/passwd", "http://", "https://user:password@example.com"} {
		if _, err := stringSocketHTTPURL(bad); err == nil {
			t.Fatalf("invalid worker endpoint accepted: %s", bad)
		}
	}
	var event stringEvent
	if err := json.Unmarshal([]byte(`{"type":"pluck","who":"aabbccddeeff","source":"ssh","x":0.5}`), &event); err != nil || event.Source != "ssh" {
		t.Fatal("authoritative lobby source marker was lost")
	}
}

// A real SSH session controls a real WebSocket. Configure must open the
// existing browser lobby through the launcher without replacing the visit.
func TestStringConfigureOpensSharedLobbyOnlyOnEnterAndKeepsSocket(t *testing.T) {
	upgrader := websocket.Upgrader{}
	requests := make(chan *http.Request, 2)
	messages := make(chan map[string]any, 8)
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests <- r.Clone(r.Context())
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.WriteJSON(stringEvent{Type: "hello", Who: r.URL.Query().Get("who"), Source: "ssh"})
		for {
			var message map[string]any
			if conn.ReadJSON(&message) != nil {
				return
			}
			messages <- message
		}
	}))
	defer worker.Close()
	content := NewContent(worker.URL, "", "", "test-relay-secret")
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &sshserver.Server{Handler: func(s sshserver.Session) { handleSSHSession(s, content) }}
	go server.Serve(listener)
	defer server.Close()
	client, err := gossh.Dial("tcp", listener.Addr().String(), &gossh.ClientConfig{User: "reader", HostKeyCallback: gossh.InsecureIgnoreHostKey(), Timeout: 3 * time.Second})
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
	stderr, _ := session.StderrPipe()
	if err := session.RequestPty("xterm-256color", 24, 80, gossh.TerminalModes{gossh.ECHO: 0}); err != nil {
		t.Fatal(err)
	}
	go io.Copy(io.Discard, out)
	opened := make(chan string, 2)
	go func() {
		scan := bufio.NewScanner(stderr)
		for scan.Scan() {
			opened <- scan.Text()
		}
	}()
	if err := session.Start("string --browser-opener"); err != nil {
		t.Fatal(err)
	}
	var request *http.Request
	select {
	case request = <-requests:
	case <-time.After(3 * time.Second):
		t.Fatal("SSH did not join the shared lobby")
	}
	if request.URL.Path != "/api/string/socket" || request.URL.Query().Get("source") != "ssh" || len(request.URL.Query().Get("who")) != 12 {
		t.Fatal("SSH joined a different lobby or omitted its identity/source hint")
	}
	path := request.URL.EscapedPath() + "?" + request.URL.RawQuery
	headers := request.Header
	want := hmacHex("test-relay-secret", relayPayload(headers.Get("X-Relay-Ts"), "GET", path, "ssh", headers.Get("X-Relay-Credential"), headers.Get("X-Relay-Client"), sha256Hex(nil)))
	if headers.Get("X-Relay-Signature") != want {
		t.Fatal("source/identity query was not covered by the existing SSH relay signature")
	}
	select {
	case message := <-messages:
		if message["type"] != "cursor" {
			t.Fatalf("hello must publish initial lobby cursor: %v", message)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("SSH did not publish its initial cursor")
	}
	select {
	case event := <-opened:
		t.Fatalf("String entry auto-opened browser: %s", event)
	case <-time.After(40 * time.Millisecond):
	}
	_, _ = io.WriteString(in, "\r")
	select {
	case event := <-opened:
		if event != "CBASSUAREZ_OPEN_URL\t"+stringLobbyURL {
			t.Fatalf("Configure opened a companion instead of existing lobby: %q", event)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Enter did not request the shared lobby browser")
	}
	_, _ = io.WriteString(in, " ")
	select {
	case message := <-messages:
		if message["type"] != "pluck" || message["x"] != 0.5 {
			t.Fatalf("Configure replaced native String controls: %v", message)
		}
		for field, want := range map[string]float64{"y": .5, "force": .7, "pull": .5, "speed": .5, "width": .5, "sign": 1} {
			if message[field] != want {
				t.Errorf("Configure/arrow changes altered space-pluck %s: got%v, want%v", field, message[field], want)
			}
		}
	case <-time.After(3 * time.Second):
		t.Fatal("native pluck stopped working after Configure")
	}
	select {
	case extra := <-requests:
		t.Fatalf("Configure opened a parallel lobby socket: %s", extra.URL)
	default:
	}
	select {
	case message := <-messages:
		if message["type"] != "cursor" || message["x"] != 0.5 {
			t.Fatalf("idle String visit lost its lobby cursor heartbeat: %v", message)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("idle SSH String did not refresh the shared lobby cursor before its five-second expiry")
	}
	_, _ = io.WriteString(in, "q")
	if err := session.Wait(); err != nil && !strings.Contains(err.Error(), "closed") {
		t.Fatal(err)
	}
}
