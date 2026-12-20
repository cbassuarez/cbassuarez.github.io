package main

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"golang.org/x/net/html"
)

const blogURL = "https://cbassuarez.com/blog/"

// The public index is the allowlist. SSH arguments select a row, never a URL.
type blogPost struct {
	title, detail, date string
	address, slug       string
	article             *blogPage[[]gemBlock]
}

// Each resource refreshes independently. Keep the last good edition through
// a failed request or a site deploy that briefly returns the homepage.
type blogPage[T any] struct {
	mu    sync.Mutex
	next  time.Time
	value T
}

func (p *blogPage[T]) read(load func(T) (T, error)) T {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !time.Now().Before(p.next) {
		v, err := load(p.value)
		if err != nil {
			p.next = time.Now().Add(letterFailureBackoff)
		} else {
			p.value = v
			p.next = time.Now().Add(letterTTL)
		}
	}
	return p.value
}

func blogText(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return ' '
		}
		return r
	}, s)
	return strings.Join(strings.Fields(s), " ")
}

var blogPath = regexp.MustCompile(`^/blog/([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+(/|\.html)$`)

func parseBlogIndex(r io.Reader) ([]blogPost, error) {
	doc, err := html.Parse(r)
	if err != nil {
		return nil, err
	}
	base, _ := url.Parse(blogURL)
	var posts []blogPost
	seen := make(map[string]bool)
	var date string
	for n := range doc.Descendants() {
		if n.Type != html.ElementNode || n.Data != "main" {
			continue
		}
		for child := range n.ChildNodes() {
			if child.Type != html.ElementNode || articleOmit(child) {
				continue
			}
			if child.Data == "h2" {
				date = articleInline(child)
				continue
			}
			if child.Data != "p" {
				continue
			}
			var post blogPost
			for el := range child.ChildNodes() {
				if el.Type != html.ElementNode || articleOmit(el) {
					continue
				}
				switch el.Data {
				case "a":
					u, err := base.Parse(articleAttr(el, "href"))
					if err != nil || u.Scheme != base.Scheme || u.Host != base.Host || u.User != nil || u.Opaque != "" || !blogPath.MatchString(u.EscapedPath()) {
						continue
					}
					post.title = articleInline(el)
					post.address = base.Scheme + "://" + base.Host + u.Path
					post.slug = strings.TrimSuffix(path.Base(u.Path), ".html")
				case "small":
					post.detail = articleInline(el)
				}
			}
			if post.title != "" && !seen[post.address] {
				seen[post.address] = true
				post.date = date
				post.article = &blogPage[[]gemBlock]{}
				posts = append(posts, post)
			}
		}
	}
	if len(posts) == 0 {
		return nil, fmt.Errorf("empty blog index")
	}
	return posts, nil
}

func (c *Content) blogHTML(address string) (io.Reader, error) {
	client := *c.client
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	req, err := http.NewRequest(http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/html")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("blog: %s", resp.Status)
	}
	// The pages carry embedded artwork and downloads, which the reader omits.
	const limit = 4 << 20
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if len(b) > limit {
		return nil, fmt.Errorf("blog HTML exceeds %d bytes", limit)
	}
	return bytes.NewReader(b), nil
}

func (c *Content) blogIndex() []blogPost {
	return c.blog.read(func(old []blogPost) ([]blogPost, error) {
		r, err := c.blogHTML(blogURL)
		if err != nil {
			return nil, err
		}
		posts, err := parseBlogIndex(r)
		if err != nil {
			return nil, err
		}
		previous := make(map[string]*blogPage[[]gemBlock], len(old))
		for _, p := range old {
			previous[p.address] = p.article
		}
		for i, p := range posts {
			if page := previous[p.address]; page != nil {
				posts[i].article = page
			}
		}
		return posts, nil
	})
}

func (p blogPost) blocks(c *Content) []gemBlock {
	return p.article.read(func(_ []gemBlock) ([]gemBlock, error) {
		r, err := c.blogHTML(p.address)
		if err != nil {
			return nil, err
		}
		return parseBlogArticle(r)
	})
}

func blogChoice(posts []blogPost, arg string) int {
	for i, p := range posts {
		if arg == strconv.Itoa(i+1) || strings.EqualFold(arg, p.slug) || arg == strings.TrimPrefix(p.address, blogURL) {
			return i
		}
	}
	return -1
}
