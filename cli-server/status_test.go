package main

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	sshserver "github.com/gliderlabs/ssh"
	gossh "golang.org/x/crypto/ssh"
)

func TestStatusCommandPreservesPunctuationWithoutAShell(t *testing.T) {
	for _, line := range []string{"Don't break the silence.", `Use an "old idea".`, "$(touch /tmp/never-executed); a literal line", "quote — one line"} {
		action, text, ok := parseStatusCommand("status set " + line)
		if !ok || action != "set" || text != line {
			t.Fatalf("lost literal status text: %q => %q, %q, %v", line, action, text, ok)
		}
	}
	if _, _, ok := parseStatusCommand("statuses set hello"); ok {
		t.Fatal("a different command must not be treated as status")
	}
	if action, text, ok := parseStatusCommand(" STATUS\tSET\t hello "); !ok || action != "set" || text != "hello" {
		t.Fatalf("whitespace command failed: %q %q %v", action, text, ok)
	}
}

func TestStatusWritesCarrySignedSSHIdentityAndSupportClear(t *testing.T) {
	v := Visitor{Surface: "ssh", Credential: strings.Repeat("a", 64), Client: strings.Repeat("c", 64)}
	var bodies []map[string]any
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/api/status" {
			t.Fatalf("unexpected status request: %s %s", r.Method, r.URL.Path)
		}
		raw, _ := io.ReadAll(r.Body)
		u, _ := url.Parse(r.URL.String())
		want := hmacHex("secret", relayPayload(r.Header.Get("X-Relay-Ts"), "POST", u.EscapedPath(), "ssh", v.Credential, v.Client, sha256Hex(raw)))
		if r.Header.Get("X-Relay-Signature") != want || r.Header.Get("X-Relay-Credential") != v.Credential || r.Header.Get("X-Relay-Surface") != "ssh" {
			t.Error("status write did not carry the signed owner's SSH identity")
		}
		var body map[string]any
		_ = json.Unmarshal(raw, &body)
		bodies = append(bodies, body)
		if body["clear"] == true {
			io.WriteString(w, `{"status":null}`)
		} else {
			io.WriteString(w, `{"status":{"text":"a public line","at":"2026-12-02T10:00:00Z"}}`)
		}
	}))
	defer worker.Close()
	c := NewContent(worker.URL, "", "", "secret")
	posted := c.SetStatus(v, "a public line", false)
	cleared := c.SetStatus(v, "", true)
	if !strings.HasPrefix(posted, "status line replaced:\na public line\n") || !strings.HasPrefix(cleared, "status line cleared.\n") {
		t.Fatalf("unexpected receipts: posted=%q cleared=%q", posted, cleared)
	}
	for _, receipt := range []string{posted, cleared} {
		for _, want := range []string{"No deployment is needed", "https://cbassuarez.com/", "about a minute", "check once per minute", "ssh ssh.cbassuarez.com status"} {
			if !strings.Contains(receipt, want) {
				t.Errorf("successful status write needs %q in its receipt: %q", want, receipt)
			}
		}
	}
	if len(bodies) != 2 || bodies[0]["text"] != "a public line" || bodies[1]["clear"] != true {
		t.Fatalf("unexpected payloads: %#v", bodies)
	}
}

func TestStatusBlocksKeylessAndGeminiWritesLocallyAndBlankInputDoesNotClear(t *testing.T) {
	c := NewContent("http://127.0.0.1:0", "", "", "secret")
	for _, v := range []Visitor{
		{Surface: "ssh"}, {Surface: "gemini", Credential: strings.Repeat("a", 64)},
	} {
		if got := c.SetStatus(v, "hello", false); !strings.Contains(got, "only seb's SSH key") {
			t.Fatalf("write wasn't refused before networking: %q", got)
		}
	}
	if got := c.SetStatus(Visitor{Surface: "ssh", Credential: strings.Repeat("a", 64)}, " \n", false); !strings.Contains(got, "unchanged") {
		t.Fatalf("cancelled or blank input should retain existing status: %q", got)
	}
}

func TestStatusReadIsPublicAndPreservesOwnerText(t *testing.T) {
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.URL.Path != "/api/status" || r.Header.Get("X-Relay-Signature") != "" {
			t.Error("public status read should use an unsigned GET")
		}
		io.WriteString(w, `{"status":{"text":"a quote — just one line","at":"2026-12-02T10:00:00Z"}}`)
	}))
	defer worker.Close()
	if got := NewContent(worker.URL, "", "", "").RenderPage("status"); got != "a quote — just one line\n" {
		t.Fatalf("unexpected public line: %q", got)
	}
}

func TestEmptyStatusReadPointsToPostingHelp(t *testing.T) {
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" {
			t.Errorf("reading an empty status attempted %s", r.Method)
		}
		io.WriteString(w, `{"status":null}`)
	}))
	defer worker.Close()
	got := NewContent(worker.URL, "", "", "").RenderStatus()
	if !strings.Contains(got, "no status line right now") || !strings.Contains(got, "ssh ssh.cbassuarez.com status help") {
		t.Fatalf("empty status should explain where to find posting instructions: %q", got)
	}
}

func TestStatusHelpWorksOverSSHWithoutAKeyOrWorkerRequest(t *testing.T) {
	var requests atomic.Int32
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		http.Error(w, "help must not contact the worker", http.StatusInternalServerError)
	}))
	defer worker.Close()
	c := NewContent(worker.URL, "", "", "secret")
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &sshserver.Server{Handler: func(s sshserver.Session) { handleSSHSession(s, c) }}
	go server.Serve(listener)
	defer server.Close()
	client, err := gossh.Dial("tcp", listener.Addr().String(), &gossh.ClientConfig{
		User: "reader", HostKeyCallback: gossh.InsecureIgnoreHostKey(), Timeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	for _, command := range []string{"status help", "status --help", "status -h"} {
		session, err := client.NewSession()
		if err != nil {
			t.Fatal(err)
		}
		body, err := session.CombinedOutput(command)
		session.Close()
		if err != nil {
			t.Fatalf("%s: %v", command, err)
		}
		for _, want := range []string{"status set", "ssh -t", "Ctrl-D", "Ctrl-C", "status clear", "allowlisted SSH key", "No build, commit or deployment", "about a minute", "https://cbassuarez.com/access#status"} {
			if !strings.Contains(string(body), want) {
				t.Errorf("%s is missing %q", command, want)
			}
		}
	}
	if requests.Load() != 0 {
		t.Fatalf("reading help made %d worker requests", requests.Load())
	}
	if !strings.Contains(c.renderHelp(), "status help") {
		t.Fatal("the general command menu must expose status posting instructions")
	}
}
