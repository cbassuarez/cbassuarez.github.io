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

func TestPlainWalkNeedsNoLauncher(t *testing.T) {
	hub, _ := soundTestHub(t)
	m := newBlogModel(nil, 80, 24)
	m.c = &Content{tenneySound: hub}
	m.push(&screen{kind: "doc", info: docLink{url: walkPage}})
	m.handle("p")
	defer m.endWalk()
	for _, size := range [][2]int{{80, 24}, {24, 10}, {70, 22}, {100, 35}} {
		m.resize(size[0], size[1])
		checkNavigationFrame(t, m, "pairing")
		frame := strings.Join(m.fullFrame(), "\n")
		if !strings.Contains(frame, "Open the sound walk") || !strings.Contains(frame, m.walkRoom.walkURL()) ||
			!strings.Contains(frame, "Listen") || strings.Contains(frame, "ssh ") || strings.Contains(frame, "| sh") {
			t.Fatalf("expected only in-session instructions at %v", size)
		}
		if strings.Contains(frame, "scan") != (size[0] >= 74 && size[1] >= 23) {
			t.Fatalf("phone option must fit the screen at %v", size)
		}
	}
}
