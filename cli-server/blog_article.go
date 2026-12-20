package main

import (
	"errors"
	"fmt"
	"io"
	"strings"

	"golang.org/x/net/html"
)

// Read the article itself, including the text the web player reveals on Read.
// Requiring a heading and body keeps a successful SPA fallback out of the cache.
func parseBlogArticle(r io.Reader) ([]gemBlock, error) {
	doc, err := html.Parse(r)
	if err != nil {
		return nil, err
	}
	for n := range doc.Descendants() {
		if n.Type == html.ElementNode && n.Data == "article" && !articleOmit(n) {
			var a articleReader
			a.walk(n, "text")
			if len(a.blocks) > 2 && a.blocks[0].kind == "title" {
				return a.blocks, nil
			}
		}
	}
	return nil, errors.New("missing blog article or title")
}

func articleAttr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

func articleOmit(n *html.Node) bool {
	switch n.Data {
	case "script", "style", "template", "noscript", "nav", "button", "form", "iframe", "svg", "audio", "video":
		return true
	case "footer":
		if articleAttr(n, "id") != "credits" {
			return true
		}
	}
	for _, a := range n.Attr {
		if a.Key == "hidden" || a.Key == "aria-hidden" && a.Val == "true" ||
			a.Key == "role" && a.Val == "doc-backlink" ||
			a.Key == "id" && (a.Val == "walk-dock" || a.Val == "walk-fallback") {
			return true
		}
	}
	return false
}

// Preserve punctuation around inline markup. A note reference and a mathematical
// exponent both use <sup>, with different meanings. Never copy href/src payloads.
func articleInline(n *html.Node) string {
	var text strings.Builder
	var visit func(*html.Node)
	visit = func(n *html.Node) {
		if n.Type == html.TextNode {
			text.WriteString(n.Data)
			return
		}
		if n.Type != html.ElementNode || articleOmit(n) {
			return
		}
		var end string
		switch n.Data {
		case "math":
			// Flattening MathML would turn exponents and binomials into products.
			if label := articleAttr(n, "aria-label"); label != "" {
				text.WriteString(label)
				return
			}
		case "img":
			if alt := articleAttr(n, "alt"); alt != "" {
				text.WriteString(" [" + alt + "] ")
			}
		case "br":
			text.WriteByte(' ')
		case "sup", "sub":
			if articleAttr(n.Parent, "role") == "doc-noteref" {
				text.WriteByte('[')
				end = "]"
			} else {
				if n.Data == "sup" {
					text.WriteString("^(")
				} else {
					text.WriteString("_(")
				}
				end = ")"
			}
		}
		for c := range n.ChildNodes() {
			visit(c)
		}
		text.WriteString(end)
	}
	visit(n)
	return blogText(text.String())
}

type articleReader struct {
	pixels int
	blocks []gemBlock
}

func (a *articleReader) add(kind, text string) {
	if text == "" {
		return
	}
	if len(a.blocks) > 0 {
		a.blocks = append(a.blocks, gemBlock{kind: "blank"})
	}
	a.blocks = append(a.blocks, gemBlock{kind: kind, text: text})
}

func (a *articleReader) walk(n *html.Node, kind string) {
	if n.Type != html.ElementNode || articleOmit(n) {
		return
	}
	switch {
	case articleAttr(n, "role") == "heading":
		a.add("title", articleInline(n))
		return
	case articleAttr(n, "role") == "img":
		if label := blogText(articleAttr(n, "aria-label")); label != "" {
			a.add(kind, "["+label+"]")
		}
		return
	case articleAttr(n, "class") == "voice-turn":
		a.add("title", "* * *"+articleInline(n))
		return
	case articleAttr(n, "id") == "footnotes":
		a.add("title", "Notes")
	}
	switch n.Data {
	case "h1", "h2", "h3", "h4", "h5", "h6", "caption":
		a.add("title", articleInline(n))
		return
	case "img":
		a.addPlate(n, kind)
		return
	case "p":
		// A manuscript plate is wrapped in a link in the last paragraph.
		if n.FirstChild != nil && n.FirstChild == n.LastChild && n.FirstChild.Data == "a" {
			link := n.FirstChild
			if link.FirstChild != nil && link.FirstChild == link.LastChild && link.FirstChild.Data == "img" {
				a.addPlate(link.FirstChild, kind)
				return
			}
		}
		a.add(kind, articleInline(n))
		return
	case "footer", "pre", "small":
		a.add(kind, articleInline(n))
		return
	case "div":
		if articleAttr(n, "class") == "subtitle" {
			a.add(kind, articleInline(n))
			return
		}
	case "blockquote":
		kind = "quote"
	case "tr":
		// The title and plates sit inside layout tables. Only data rows
		// flatten to one text block, with cell boundaries that survive reflow.
		if articleAttr(n.Parent.Parent, "role") != "presentation" {
			var values []string
			for cell := range n.ChildNodes() {
				if cell.Type == html.ElementNode && (cell.Data == "td" || cell.Data == "th") {
					values = append(values, articleInline(cell))
				}
			}
			a.add(kind, strings.Join(values, " | "))
			return
		}
	}
	before := len(a.blocks)
	number := 0
	for c := range n.ChildNodes() {
		start := len(a.blocks)
		a.walk(c, kind)
		if n.Data == "ol" && c.Type == html.ElementNode && c.Data == "li" && len(a.blocks) > start {
			number++
			if a.blocks[start].kind == "blank" {
				start++
			}
			a.blocks[start].text = fmt.Sprintf("[%d] %s", number, a.blocks[start].text)
		}
	}
	// These can contain a paragraph or just inline text.
	if before == len(a.blocks) {
		switch n.Data {
		case "li", "blockquote", "figcaption":
			a.add(kind, articleInline(n))
		}
	}
}
