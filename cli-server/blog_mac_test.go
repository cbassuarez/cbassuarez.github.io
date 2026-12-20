package main

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/gliderlabs/ssh"
)

type macSession struct {
	ssh.Session
	user, raw string
	pty       bool
}

func (s macSession) User() string                            { return s.user }
func (s macSession) RawCommand() string                      { return s.raw }
func (s macSession) Pty() (ssh.Pty, <-chan ssh.Window, bool) { return ssh.Pty{}, nil, s.pty }

func TestBlogMacLauncher(t *testing.T) {
	want, err := os.ReadFile("ssh-blog-mac.sh")
	if err != nil {
		t.Fatal(err)
	}
	if len(want) == 0 || bytes.ContainsAny(want, "\r\x1b") {
		t.Fatal("expected a nonempty shell script with Unix line endings and no ANSI escapes")
	}
	c, calls := testBlog(t)
	var out bytes.Buffer
	serveBlog(macSession{user: "blog", raw: "mac"}, c, Visitor{}, &out, []string{"mac"})
	if calls.Load() != 0 || !bytes.Equal(out.Bytes(), want) {
		t.Fatal("mac should serve the exact launcher without fetching the blog")
	}
	for _, tc := range []macSession{
		{user: "blog", raw: "mac", pty: true},
		{user: "portfolio", raw: "blog mac"},
		{user: "BLOG", raw: "mac"},
		{user: "blog", raw: "blog mac"},
		{user: "blog", raw: " mac "},
		{user: "blog", raw: "mac extra"},
		{user: "blog", raw: ""},
	} {
		out.Reset()
		args := strings.Fields(strings.TrimPrefix(tc.raw, "blog "))
		serveBlog(tc, c, Visitor{}, &out, args)
		if bytes.Contains(out.Bytes(), want) {
			t.Errorf("unexpected launcher for user %q command %q pty=%t", tc.user, tc.raw, tc.pty)
		}
	}
}

func TestBlogMacTip(t *testing.T) {
	hub, _ := soundTestHub(t)
	m := newBlogModel(nil, 80, 24)
	m.c = &Content{tenneySound: hub}
	m.push(&screen{kind: "doc", info: docLink{url: walkPage}})
	m.handle("p")
	defer m.endWalk()
	frame := strings.Join(m.fullFrame(), "\n")
	if !strings.Contains(frame, "Open the sound walk") || !strings.Contains(frame, "ssh blog@ssh.cbassuarez.com mac | sh") {
		t.Fatal("the pairing screen should offer both the player link and the no-install Mac command")
	}
}
