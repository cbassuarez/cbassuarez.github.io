package main

import (
	"net"
	"net/url"
	"strings"
	"testing"
	"time"
)

// The same vector is checked in workers/seb-feed/test/messages.core.test.js.
func TestRelaySignatureMatchesWorkerVector(t *testing.T) {
	const secret = "test-relay-secret"
	bodyHash := sha256Hex([]byte("hello"))
	if bodyHash != "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" {
		t.Fatalf("body hash = %s", bodyHash)
	}
	got := hmacHex(secret, relayPayload("1796000000000", "post", "/api/dm", "ssh",
		strings.Repeat("a", 64), strings.Repeat("b", 64), bodyHash))
	const want = "6674d86542b5bb930037738a8dcc30aa23ffca8d505153a16cf036b6bb9fb854"
	if got != want {
		t.Fatalf("signature = %s, want %s", got, want)
	}
}

func TestSignRelayHeaders(t *testing.T) {
	u, _ := url.Parse("https://worker.example/api/mail?x=1")
	v := Visitor{Surface: "gemini", Credential: strings.Repeat("c", 64), Client: strings.Repeat("d", 64)}
	now := time.UnixMilli(1796000000000)
	h := signRelay("s", "POST", u, []byte(`{}`), v, now)
	want := hmacHex("s", relayPayload("1796000000000", "POST", "/api/mail?x=1", "gemini", v.Credential, v.Client, sha256Hex([]byte(`{}`))))
	if h.Get("X-Relay-Signature") != want {
		t.Fatal("signature does not cover method, path with query, identity and body")
	}
	if h.Get("X-Relay-Ts") != "1796000000000" || h.Get("X-Relay-Surface") != "gemini" {
		t.Fatal("missing relay fields")
	}
}

func TestVisitorNeverCarriesRawIdentity(t *testing.T) {
	addr := &net.TCPAddr{IP: net.ParseIP("203.0.113.7"), Port: 51000}
	v := NewVisitor("ssh", []byte("raw-public-key-bytes"), addr, "secret")
	if strings.Contains(v.Client, "203.0.113.7") || len(v.Client) != 64 {
		t.Fatalf("client should be a keyed hash, got %q", v.Client)
	}
	if v.Credential != sha256Hex([]byte("raw-public-key-bytes")) {
		t.Fatal("credential should be the sha256 of the key")
	}
	if NewVisitor("ssh", nil, addr, "secret").CanReceiveReplies() {
		t.Fatal("a keyless visitor cannot receive replies")
	}
	other := NewVisitor("ssh", nil, &net.TCPAddr{IP: net.ParseIP("203.0.113.7"), Port: 1}, "secret")
	if other.Client != v.Client {
		t.Fatal("the client hash should not depend on the source port")
	}
}
