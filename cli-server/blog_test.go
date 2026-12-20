package main

import (
	"bytes"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type blogTransport func(*http.Request) (*http.Response, error)

func (f blogTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func testBlog(t *testing.T) (*Content, *atomic.Int32) {
	t.Helper()
	c := NewContent("", "", "", "")
	var calls atomic.Int32
	c.client.Transport = blogTransport(func(r *http.Request) (*http.Response, error) {
		calls.Add(1)
		if r.URL.Scheme != "https" || r.URL.Host != "cbassuarez.com" || r.Method != "GET" || !strings.HasPrefix(r.URL.Path, "/blog/") {
			t.Errorf("unexpected request: %v", r.URL)
			return nil, os.ErrNotExist
		}
		file := "../public" + r.URL.Path
		if strings.HasSuffix(file, "/") {
			file += "index.html"
		}
		in, err := os.Open(file)
		if err != nil {
			return nil, err
		}
		return &http.Response{StatusCode: 200, Body: in}, nil
	})
	return c, &calls
}

func TestBlogIndexAndPipes(t *testing.T) {
	c, _ := testBlog(t)
	posts := c.blogIndex()
	var out bytes.Buffer
	writeBlogIndex(&out, posts)
	for _, slug := range []string{"continue", "zeroth-order"} {
		i := blogChoice(posts, slug)
		if i < 0 || !strings.Contains(out.String(), blogCommand+" "+slug) {
			t.Fatalf("missing %q: %s", slug, out.String())
		}
		p := posts[i]
		var b bytes.Buffer
		writeBlogArticle(&b, p, p.blocks(c))
		text := b.String()
		if !strings.Contains(text, p.title) || !strings.Contains(text, "Notes\n") || strings.ContainsAny(text, "\x1b\r") || strings.Contains(text, "base64,") {
			t.Errorf("bad plain edition of %s", slug)
		}
	}
	if blogChoice(posts, "1") != 0 || blogChoice(posts, "../") != -1 || blogChoice(posts, "https://example.com/") != -1 {
		t.Fatal("only listed posts should resolve")
	}
}

func TestBlogLinksAndControlCharacters(t *testing.T) {
	src := "<main><p><a href='/blog/a/'>A&#27;B</a><small>Hi\nthere!</small></p>" +
		"<p><a href='//example.com/blog/x/'>other</a></p><p><a href='/blog/b/%2F/'>escaped</a></p>" +
		"<p><a href='/blog/b/../../admin/'>outside</a></p><p><a href='a/'>duplicate</a></p></main>"
	posts, err := parseBlogIndex(strings.NewReader(src))
	if err != nil || len(posts) != 1 || posts[0].address != blogURL+"a/" || posts[0].title != "A B" || posts[0].detail != "Hi there!" {
		t.Fatalf("index: %+v %v", posts, err)
	}
}

func TestBlogConcurrentRefreshAndStaleCopy(t *testing.T) {
	c, calls := testBlog(t)
	var wg sync.WaitGroup
	for range 12 {
		wg.Go(func() {
			posts := c.blogIndex()
			if len(posts) == 0 || len(posts[0].blocks(c)) == 0 {
				t.Error("missing edition")
			}
		})
	}
	wg.Wait()
	if calls.Load() != 2 {
		t.Fatalf("%d requests for a single index and article", calls.Load())
	}
	cached := c.blogIndex()[0]
	c.blog.next = time.Time{}
	if c.blogIndex()[0].article != cached.article {
		t.Fatal("index refresh discarded cached article")
	}
	cached.article.next = time.Time{}
	c.client.Transport = blogTransport(func(r *http.Request) (*http.Response, error) {
		calls.Add(1)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("<main>Home</main>"))}, nil
	})
	for range 2 {
		if len(cached.blocks(c)) == 0 {
			t.Error("missing stale copy")
		}
	}
	if calls.Load() != 4 {
		t.Fatal("missing failure backoff")
	}
}

func TestBlogScreens(t *testing.T) {
	c, _ := testBlog(t)
	m := newBlogModel(c.blogIndex(), 80, 24)
	m.c = c
	m.later = make(chan func(), 4)
	m.done = make(chan struct{})
	defer close(m.done)
	wait := func() {
		t.Helper()
		select {
		case f := <-m.later:
			f()
		case <-time.After(4 * time.Second):
			t.Fatal("timeout opening article")
		}
	}
	for _, key := range []string{"\r", "2"} {
		m.handle(key)
		wait()
		s := m.top()
		if s.kind != "doc" {
			t.Fatal("expected full text")
		}
		m.handle(" ")
		pos := s.scroll
		m.handle("n")
		if m.top() == s || m.top().blocks[0].text != "Notes" {
			t.Fatal("missing notes")
		}
		m.handle("\x1b")
		if m.top() != s || pos == 0 || s.scroll != pos {
			t.Fatal("lost place returning from notes")
		}
		m.handle("w")
		if m.top().kind != "info" || !strings.HasPrefix(m.top().info.url, blogURL) {
			t.Fatal("web edition")
		}
		m.handle("\x1b")
		for _, width := range []int{24, 40, 80, 160} {
			m.resize(width, 20)
			for _, line := range s.doc(m.contentW()).lines {
				if visibleWidth(line) > m.contentW() {
					t.Errorf("width %d: %q", width, line)
					break
				}
			}
		}
		m.handle("\x1b")
		if m.top().kind != "list" {
			t.Fatal("missing index")
		}
	}
	m.handle("1")
	m.handle("\x1b")
	wait()
	if m.top().kind != "list" {
		t.Fatal("canceled load reopened")
	}
	m.handle("q")
	if !m.quit {
		t.Fatal("q should exit")
	}
}
