package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// The live snapshot's oldest log entry stores members as bare strings; before
// this fix, that one entry made `ssh ... room` fail outright.
func TestRoomSnapshotAcceptsLegacyMembers(t *testing.T) {
	snapshot := `{"count":0,"currentInstance":null,"serverNow":1796074520946,"log":[
	  {"startedAt":1794781171168,"endedAt":1794781206961,"durationMs":35793,"peak":2,
	   "members":[{"who":"5f26dc46","location":"Forest City, US"},{"who":"9b0ba7d6","location":"Prineville, US"}]},
	  {"startedAt":1777701990000,"endedAt":1777702028912,"durationMs":38912,"peak":2,"members":["894afc56eb26","1a2b3c"]}]}`
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, snapshot)
	}))
	defer worker.Close()
	out := NewContent(worker.URL, "", "", "").renderRoom()
	if strings.Contains(out, "unexpected response") {
		t.Fatalf("legacy entry still breaks the room: %q", out)
	}
	if !strings.Contains(out, "currently closed") {
		t.Fatalf("expected the closed-room summary, got %q", out)
	}
}

func TestGeminiAsksForInputAndCertificates(t *testing.T) {
	c := NewContent("http://127.0.0.1:0", "", "", "secret")
	noCert := Visitor{Surface: "gemini", Client: strings.Repeat("b", 64)}
	withCert := Visitor{Surface: "gemini", Credential: strings.Repeat("a", 64), Client: noCert.Client}

	cases := []struct {
		path, input string
		v           Visitor
		code        int
	}{
		{"/dm", "", noCert, 10},
		{"/board/post", "", noCert, 10},
		{"/mail", "", noCert, 60},
		{"/sign", "", noCert, 60},
		{"/sign", "", withCert, 10},
	}
	for _, tc := range cases {
		code, _, _, handled := geminiMessageRoute(tc.path, tc.input, tc.v, c)
		if !handled || code != tc.code {
			t.Errorf("%s (cert=%v): got %d, want %d", tc.path, tc.v.CanReceiveReplies(), code, tc.code)
		}
	}
	if _, _, _, handled := geminiMessageRoute("/feed", "", noCert, c); handled {
		t.Error("non-message paths should fall through to the existing pages")
	}
}

func TestDMIsSignedAndExplainsReplies(t *testing.T) {
	var got http.Header
	var body map[string]string
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r.Header.Clone()
		_ = json.NewDecoder(r.Body).Decode(&body)
		io.WriteString(w, `{"ok":true,"id":"abc123def","status":"unread","repliesPossible":false,"deletable":false}`)
	}))
	defer worker.Close()
	c := NewContent(worker.URL, "", "", "secret")
	out := c.SendDM(Visitor{Surface: "ssh", Client: strings.Repeat("b", 64)}, "hello seb")
	if got.Get("X-Relay-Signature") == "" || got.Get("X-Relay-Surface") != "ssh" {
		t.Fatal("dm was not sent through the signed relay")
	}
	if body["text"] != "hello seb" {
		t.Fatalf("body = %v", body)
	}
	if !strings.Contains(out, "without a key") {
		t.Fatalf("a keyless sender should be told replies can't reach them: %q", out)
	}
}

func TestWorkerErrorsBecomeOneLine(t *testing.T) {
	line := friendlyError(422, apiError{Error: "not_allowed_on_board", Reason: "email"})
	if !strings.Contains(line, "dm") {
		t.Fatalf("an email on the board should point to dm: %q", line)
	}
	if friendlyError(403, apiError{Error: "not_allowed"}) != "the inbox only opens for seb's key." {
		t.Fatal("non-admin inbox message")
	}
}

func TestCRLFWriter(t *testing.T) {
	var b bytes.Buffer
	crlfWriter{&b}.Write([]byte("a\nb\r\nc"))
	if b.String() != "a\r\nb\r\nc" {
		t.Fatalf("got %q", b.String())
	}
}
