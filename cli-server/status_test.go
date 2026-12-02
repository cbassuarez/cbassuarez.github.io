package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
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
	if got := c.SetStatus(v, "a public line", false); !strings.Contains(got, "replaced:\na public line") {
		t.Fatalf("unexpected success message: %q", got)
	}
	if got := c.SetStatus(v, "", true); got != "status line cleared.\n" {
		t.Fatalf("unexpected clear message: %q", got)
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
