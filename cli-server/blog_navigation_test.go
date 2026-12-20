package main

import (
	"strings"
	"testing"
	"time"
)

func welcomeBlog(t *testing.T, w, h int) *tuiModel {
	t.Helper()
	m := navigationModel(t, w, h)
	m.c, _ = testBlog(t)
	m.later = make(chan func(), 4)
	m.done = make(chan struct{})
	t.Cleanup(func() { close(m.done) })
	return m
}

func awaitBlogScreen(t *testing.T, m *tuiModel) {
	t.Helper()
	select {
	case f := <-m.later:
		f()
	case <-time.After(5 * time.Second):
		t.Fatal("timed out loading the blog")
	}
}

func TestWelcomeBlogShortcutAndReturn(t *testing.T) {
	m := welcomeBlog(t, 80, 24)
	welcome := m.top()
	frame := m.fullFrame()
	if !strings.Contains(frame[len(frame)-1], "B blog") || !strings.Contains(strings.Join(frame[:len(frame)-4], "\n"), "blog") {
		t.Fatal("welcome must show both a blog link and shortcut at 80×24")
	}
	m.handle("G")
	end := welcome.scroll
	m.handle("b")
	if m.top() != welcome || welcome.scroll >= end {
		t.Fatal("lowercase b must still page up")
	}
	m.handle("G")
	m.handle("B")
	awaitBlogScreen(t, m)
	index := m.top()
	if !index.blog || index.kind != "list" || !strings.Contains(strings.Join(m.fullFrame(), "\n"), "esc back") {
		t.Fatal("missing nested index or return hint")
	}
	checkNavigationFrame(t, m, "blog index")
	m.handle("1")
	awaitBlogScreen(t, m)
	article := m.top()
	if !article.blog || article.kind != "doc" || article.printHeight == 0 || m.welcomeScreen(article) {
		t.Fatal("entry did not open the blog reader")
	}
	checkNavigationFrame(t, m, "blog article")
	m.handle(" ")
	scroll := article.scroll
	m.handle("n")
	if m.top() == article || !m.top().blog {
		t.Fatal("nested notes did not open")
	}
	m.handle("\x1b")
	if m.top() != article || article.scroll != scroll {
		t.Fatal("notes lost the reading position")
	}
	m.handle("\x1b")
	if m.top() != index {
		t.Fatal("article did not return to the same index")
	}
	m.handle("\x1b")
	if m.top() != welcome || m.quit || welcome.scroll != end || welcome.focus != -1 {
		t.Fatal("index did not return to the same welcome position")
	}
	m.handle("p")
	if !m.top().portfolio || m.top().blog {
		t.Fatal("welcome no longer opens the portfolio")
	}
}

func TestWelcomeBlogLinkAndResize(t *testing.T) {
	m := welcomeBlog(t, 80, 24)
	welcome := m.top()
	m.handle("\t")
	if welcome.focus < 0 || welcome.doc(m.contentW()).links[welcome.focus].target != "letter:blog" {
		t.Fatal("blog should follow CONSTRUCTIONS")
	}
	focus := welcome.focus
	m.handle("\r")
	awaitBlogScreen(t, m)
	m.handle("1")
	awaitBlogScreen(t, m)
	for _, size := range [][2]int{{100, 18}, {120, 40}, {40, 12}} {
		m.resize(size[0], size[1])
		checkNavigationFrame(t, m, "resized blog article")
	}
	m.handle("\x1b")
	m.handle("\x1b")
	if m.top() != welcome || m.quit || welcome.focus != focus || welcome.printHeight != 0 {
		t.Fatal("resizing the reader replaced or reformatted the welcome letter")
	}
	link := welcome.doc(m.contentW()).links[focus]
	if link.first < welcome.scroll || link.first >= welcome.scroll+m.docBodyHeight(welcome) {
		t.Fatal("the blog link was offscreen after returning")
	}
	checkNavigationFrame(t, m, "restored welcome")
}

func TestWelcomeBlogMenuAndCancellation(t *testing.T) {
	for _, size := range [][2]int{{24, 10}, {80, 24}, {100, 18}, {120, 40}} {
		m := welcomeBlog(t, size[0], size[1])
		welcome := m.top()
		m.handle("B")
		m.handle("\x1b")
		awaitBlogScreen(t, m)
		if m.top() != welcome {
			t.Fatal("canceled request reopened the blog")
		}
		m.handle("\x02")
		m.handle("\x1b[A")
		if m.railSel != blogRoute || !strings.Contains(strings.Join(m.fullFrame(), "\n"), "blog") {
			t.Fatal("menu does not show blog")
		}
		m.handle("\r")
		awaitBlogScreen(t, m)
		if m.activeRoute() != blogRoute || !m.top().blog {
			t.Fatal("menu failed to open blog")
		}
		checkNavigationFrame(t, m, "blog via menu")
		m.handle("\x02")
		m.handle("\x1b[B")
		m.handle("\r")
		if m.top() != welcome || m.quit {
			t.Fatal("menu failed to return to welcome")
		}
	}
}

func TestDirectBlogEscStillQuits(t *testing.T) {
	m := newBlogModel(nil, 80, 24)
	m.handle("\x1b")
	if !m.quit {
		t.Fatal("direct blog account should exit at the index")
	}
}

func TestWelcomeBlogWalkExit(t *testing.T) {
	hub, _ := soundTestHub(t)
	for _, viaMenu := range []bool{false, true} {
		m := newLetterModel(FallbackLetter, 80, 24)
		welcome := m.top()
		m.push(blogIndexScreen(nil))
		m.push(&screen{kind: "doc", info: docLink{url: walkPage}, blocks: []gemBlock{
			{kind: "text", text: "Essay"}, {kind: "title", text: "Notes"},
		}})
		r, err := hub.newRoom(true)
		if err != nil {
			t.Fatal(err)
		}
		m.walkRoom = r
		m.handle("n")
		m.handle("\x1b")
		if r.Ended() {
			t.Fatal("closing notes ended the walk")
		}
		if viaMenu {
			m.navigate(0)
		} else {
			m.handle("\x1b")
			if !r.Ended() || m.top().kind != "list" {
				t.Fatal("returning to the index should end the walk")
			}
			m.handle("\x1b")
		}
		if m.top() != welcome || m.walkRoom != nil || !r.Ended() {
			t.Fatal("returning to welcome left a walk open")
		}
	}
}
