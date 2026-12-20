package main

import (
	_ "embed"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/gliderlabs/ssh"
)

const blogCommand = "ssh blog@ssh.cbassuarez.com"

//go:embed ssh-blog-mac.sh
var blogMacLauncher []byte

func writeBlogIndex(w io.Writer, posts []blogPost) {
	fmt.Fprintln(w, "seb suarez / blog")
	var date string
	for i, p := range posts {
		if p.date != date {
			date = p.date
			fmt.Fprintln(w, "\n"+date)
		}
		fmt.Fprintf(w, "\n%d. %s\n", i+1, p.title)
		if p.detail != "" {
			fmt.Fprintln(w, "   "+p.detail)
		}
		fmt.Fprintf(w, "   %s %s\n", blogCommand, p.slug)
	}
	fmt.Fprintln(w, "\n"+blogURL)
}

func writeBlogArticle(w io.Writer, p blogPost, blocks []gemBlock) {
	fmt.Fprintln(w, p.address+"\n")
	for _, b := range blocks {
		if b.kind == "blank" {
			fmt.Fprintln(w)
			continue
		}
		indent := ""
		if b.kind == "quote" {
			indent = "> "
		}
		for _, line := range wrapWords(b.text, gemtextWidth, indent, indent) {
			fmt.Fprintln(w, line)
		}
	}
}

// Only the blog account's explicit --player command can pair on stderr.
// Other accounts can also enter serveBlog through a "blog ..." command.
func blogPlayerCommand(s ssh.Session, args []string) bool {
	return len(args) == 1 && args[0] == "--player" && s.User() == "blog" && s.RawCommand() == "--player"
}

func serveBlog(s ssh.Session, c *Content, v Visitor, w io.Writer, args []string) {
	// Only the exact non-PTY request serves the launcher. Write it verbatim
	// before loading the blog so a page outage cannot send prose to a shell.
	if len(args) == 1 && args[0] == "mac" && s.User() == "blog" && s.RawCommand() == "mac" {
		if _, _, interactive := s.Pty(); interactive {
			fmt.Fprintln(w, "Omit -t to request the Mac launcher.")
			return
		}
		_, _ = w.Write(blogMacLauncher)
		return
	}
	if len(args) == 1 && args[0] == "walk" {
		serveStreet(s, c)
		return
	}
	posts := c.blogIndex()
	if len(posts) == 0 {
		fmt.Fprintln(w, "The blog is unavailable right now. "+blogURL)
		return
	}
	player := blogPlayerCommand(s, args)
	if len(args) > 0 && !player {
		i := blogChoice(posts, args[0])
		if len(args) == 1 && i >= 0 {
			p := posts[i]
			blocks := p.blocks(c)
			if len(blocks) == 0 {
				fmt.Fprintln(w, "Couldn’t load this piece. "+p.address)
				return
			}
			writeBlogArticle(w, p, blocks)
			return
		}
		if args[0] != "help" && args[0] != "--help" {
			fmt.Fprint(w, "Choose a title by number or name.\n\n")
		}
		writeBlogIndex(w, posts)
		return
	}
	pty, _, interactive := s.Pty()
	if !interactive || pty.Term == "dumb" || pty.Window.Width < 24 || pty.Window.Height < 10 {
		writeBlogIndex(w, posts)
		return
	}
	m := newBlogModel(posts, pty.Window.Width, pty.Window.Height)
	if player {
		m.walkPlayer = s.Stderr()
	}
	runModel(s, c, v, startKeys(s, s.Context().Done()), m)
}

func newBlogModel(posts []blogPost, w, h int) *tuiModel {
	return &tuiModel{w: w, h: h, blogMode: true, doc: gemDoc{title: "blog"}, stack: []*screen{blogIndexScreen(posts)}}
}

func blogIndexScreen(posts []blogPost) *screen {
	index := &screen{kind: "list", title: "index", accent: mtaBlue, focus: -1, blog: true}
	for i, p := range posts {
		detail := strings.TrimSuffix(p.date+" · "+p.detail, " · ")
		if p.date == "" {
			detail = p.detail
		}
		index.items = append(index.items, listItem{
			key: strconv.Itoa(i + 1), label: p.title, detail: detail,
			enter: func(m *tuiModel) {
				c := m.c
				m.async(p.slug, func() (*screen, string) {
					blocks := p.blocks(c)
					if len(blocks) == 0 {
						return nil, "Couldn’t load this piece. " + p.address
					}
					return &screen{kind: "doc", title: p.slug, accent: mtaBlue, blocks: blocks,
						info: docLink{kind: linkWeb, label: p.title, url: p.address, target: p.address}}, ""
				})
			},
		})
	}
	return index
}

func (m *tuiModel) blogKey(s *screen, key string) bool {
	// The blog is a read-only visit.
	if key == "m" {
		return true
	}
	if s.kind == "walk" {
		if key == "y" || isEnter(key) {
			m.intent = &tuiIntent{kind: "copy", text: m.walkRoom.walkURL()}
			return true
		}
		if isBack(key) || isLeft(key) {
			m.pop()
			return true
		}
	}
	readingWalk := s.kind == "doc" && s.info.url == walkPage
	if readingWalk || s.kind == "walk" || (s.kind == "plates" && m.walkRoom != nil) {
		if key == "p" || key == "[" || key == "]" {
			m.controlWalk(key)
			return true
		}
	}
	if s.kind == "doc" && len(m.stack) >= 2 && m.stack[len(m.stack)-2].kind == "list" && (isBack(key) || isLeft(key)) {
		m.endWalk()
	}
	switch s.kind {
	case "plates":
		return m.plateKey(s, key)
	case "list":
		if i := digitKey(key, len(s.items)); i >= 0 {
			s.sel = i
			s.items[i].enter(m)
			return true
		}
		if isBack(key) || isLeft(key) {
			if len(m.stack) == 1 {
				m.quit = true
			} else {
				m.pop()
				if m.top().kind == "doc" {
					m.ensureVisible()
				}
			}
			return true
		}
	case "doc":
		if m.pagePrint(s, key) {
			return true
		}
		switch key {
		case "i":
			m.showPlates(s)
			return true
		case "w":
			m.open(s.info)
			return true
		case "n":
			// Push a separate view so Escape returns to the exact reading line.
			for i, b := range s.blocks {
				if i > 0 && b.kind == "title" && b.text == "Notes" {
					m.push(&screen{kind: "doc", title: s.title, accent: s.accent, blocks: s.blocks[i:], info: s.info})
					break
				}
			}
			return true
		}
	}
	return false
}
