package main

// ssh portfolio@ssh.cbassuarez.com: the portfolio as an interactive TUI.
//
// This file: styling helpers, gemtext, where links go, and drawing documents.
// tui_screens.go has the screens and keys, tui_session.go the ssh session,
// tui_marks.go the projects' marks, tui_source.go the source browser,
// tui_live.go the live pieces and downloads. Content comes from the .gmi
// files; see tui_text.go for where to edit what.

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// ── palette (xterm-256), from nus's Broadsheet tokens ─────────────────────

const (
	colCobalt   = mtaBlue   // Blueprint
	colWhite    = 231       // text on colour
	colGold     = mtaYellow // command text, always on colCode
	colOrnament = mtaBlue   // the ornament: ≥3:1 on light and dark backgrounds
	colMuted    = 244       // rules and dividers only: never text (3.9:1 on white)
	colCode     = 234       // command background
)

// red, blue, gold, green, violet, teal: one per project, in order.
// Deep enough that white text on them is ≥4.5:1, and visible (≥3:1) as marks
// on white, black and #1e1e1e. Text itself stays in the terminal's own colour.
var signalColors = []int{mtaRed, mtaBlue, mtaOrange, mtaGreen, mtaPurple, mtaTurquoise}

func fg(n int) string {
	if rgb, ok := mtaRGB[n]; ok {
		return fmt.Sprintf("\x1b[38;2;%d;%d;%dm", rgb[0], rgb[1], rgb[2])
	}
	return fmt.Sprintf("\x1b[38;5;%dm", n)
}
func bg(n int) string {
	if rgb, ok := mtaRGB[n]; ok {
		return fmt.Sprintf("\x1b[48;2;%d;%d;%dm", rgb[0], rgb[1], rgb[2])
	}
	return fmt.Sprintf("\x1b[48;5;%dm", n)
}

const (
	sgrReset  = "\x1b[0m"
	sgrBold   = "\x1b[1m"
	sgrItalic = "\x1b[3m"
	sgrUnder  = "\x1b[4m"
)

var preGap = regexp.MustCompile(`\s{3,}`)

var ansiSeq = regexp.MustCompile("\x1b\\[[0-9;?]*[A-Za-z]|\x1b\\]8;;[^\x1b]*\x1b\\\\|\x1b\\]52;[^\x07]*\x07")

// visibleWidth is the on-screen width of a styled line.
func visibleWidth(s string) int {
	return utf8.RuneCountInString(ansiSeq.ReplaceAllString(s, ""))
}

// link makes text clickable in terminals that support OSC 8.
func link(url, text string) string {
	return "\x1b]8;;" + url + "\x1b\\" + text + "\x1b]8;;\x1b\\"
}

func clip(s string, width int) string {
	if width <= 0 {
		return ""
	}
	if utf8.RuneCountInString(s) <= width {
		return s
	}
	r := []rune(s)
	if width == 1 {
		return string(r[:1])
	}
	return string(r[:width-1]) + "…"
}

// hardWrap breaks an unbreakable string (a URL) into width-sized pieces.
func hardWrap(s string, width int) []string {
	r := []rune(s)
	if width < 1 {
		width = 1
	}
	var out []string
	for len(r) > width {
		out = append(out, string(r[:width]))
		r = r[width:]
	}
	return append(out, string(r))
}

// padTo pads a styled line with spaces to a visible width.
func padTo(s string, width int) string {
	if gap := width - visibleWidth(s); gap > 0 {
		return s + strings.Repeat(" ", gap)
	}
	return s
}

// ── gemtext as a document ────────────────────────────────────────────────

type gemBlock struct {
	plate *blogPlate
	kind  string // text, link, pre, plain, item, quote, sub, head, title, blank
	text  string
	url   string
}

type gemSection struct {
	heading string
	blocks  []gemBlock
}

type gemDoc struct {
	title    string
	intro    []gemBlock
	sections []gemSection
}

func parseGemDoc(src string) gemDoc {
	var doc gemDoc
	add := func(b gemBlock) {
		if len(doc.sections) == 0 {
			doc.intro = append(doc.intro, b)
		} else {
			last := &doc.sections[len(doc.sections)-1]
			last.blocks = append(last.blocks, b)
		}
	}
	pre := false
	for _, raw := range strings.Split(strings.ReplaceAll(src, "\r", ""), "\n") {
		if strings.HasPrefix(raw, "```") {
			pre = !pre
			continue
		}
		if pre {
			add(gemBlock{kind: "pre", text: raw})
			continue
		}
		line := strings.TrimRight(raw, " \t")
		switch {
		case line == "":
			add(gemBlock{kind: "blank"})
		case strings.HasPrefix(line, "### "):
			add(gemBlock{kind: "sub", text: strings.TrimSpace(line[4:])})
		case strings.HasPrefix(line, "## "):
			doc.sections = append(doc.sections, gemSection{heading: strings.TrimSpace(line[3:])})
		case strings.HasPrefix(line, "# "):
			if doc.title == "" {
				doc.title = strings.TrimSpace(line[2:])
			} else {
				doc.sections = append(doc.sections, gemSection{heading: strings.TrimSpace(line[2:])})
			}
		case strings.HasPrefix(line, "=>"):
			fields := spaceRun.Split(strings.TrimSpace(line[2:]), -1)
			u := fields[0]
			if strings.HasPrefix(u, "/") {
				u = geminiHost + u
			}
			label := strings.Join(fields[1:], " ")
			if label == "" {
				label = u
			}
			add(gemBlock{kind: "link", text: label, url: u})
		case strings.HasPrefix(line, "* "):
			add(gemBlock{kind: "item", text: line[2:]})
		case strings.HasPrefix(line, ">"):
			add(gemBlock{kind: "quote", text: strings.TrimSpace(line[1:])})
		default:
			add(gemBlock{kind: "text", text: line})
		}
	}
	return doc
}

// flatten turns a whole document into one readable column.
func flatten(d gemDoc) []gemBlock {
	var out []gemBlock
	if d.title != "" {
		out = append(out, gemBlock{kind: "title", text: d.title}, gemBlock{kind: "blank"})
	}
	out = append(out, d.intro...)
	for _, s := range d.sections {
		out = append(out, gemBlock{kind: "blank"}, gemBlock{kind: "head", text: s.heading})
		out = append(out, s.blocks...)
	}
	return out
}

// plainBlocks shows server text (the board, the feed) keeping its indents.
func plainBlocks(text string) []gemBlock {
	var out []gemBlock
	for _, l := range strings.Split(strings.TrimRight(text, "\n"), "\n") {
		if strings.TrimSpace(l) == "" {
			out = append(out, gemBlock{kind: "blank"})
		} else {
			out = append(out, gemBlock{kind: "plain", text: l})
		}
	}
	return out
}

// ── links: where each one goes ───────────────────────────────────────────

type linkKind int

const (
	linkWeb       linkKind = iota // leaves the terminal
	linkHere                      // read inside the TUI
	linkPlay                      // a live piece, run here
	linkImage                     // drawn here
	linkFile                      // a download command
	linkDownloads                 // nus releases, per platform
	linkSource                    // a repository, browsed here
)

var linkMarks = map[linkKind]string{linkWeb: "↗", linkHere: "→", linkPlay: "▶", linkImage: "□", linkFile: "↓", linkDownloads: "↓", linkSource: "§"}

const (
	paperGemtext = "https://cbassuarez.com/papers/concerning-human-understanding.gmi"
	nusReleases  = "https://github.com/cbassuarez/nus/releases"
)

func classifyLink(raw string) (linkKind, string) {
	u := strings.TrimSpace(raw)
	if strings.HasPrefix(u, "letter:") {
		return linkHere, u
	}
	if strings.HasPrefix(u, geminiHost) {
		path := strings.TrimSuffix(strings.TrimPrefix(u, geminiHost), "/")
		switch path {
		case "/string":
			return linkPlay, "string"
		case "/dm":
			return linkPlay, "dm"
		case "/board/post":
			return linkPlay, "post"
		case "/sign":
			return linkPlay, "sign"
		case "/board":
			return linkHere, "board"
		case "/room", "/anteroom":
			return linkHere, "room"
		case "/feed":
			return linkHere, "feed"
		case "/mail":
			return linkHere, "mail"
		case "/portfolio/nus":
			return linkHere, "case"
		}
		return linkHere, "page:" + strings.TrimPrefix(path, "/")
	}
	low := strings.ToLower(u)
	// ssh://…/<tool>: something that runs inside this TUI (dmosh, the scales…).
	if strings.HasPrefix(low, "ssh://") {
		rest := u[len("ssh://"):]
		if i := strings.Index(rest, "/"); i >= 0 {
			return linkPlay, "tool:" + strings.Trim(rest[i:], "/")
		}
		return linkPlay, "tool:"
	}
	path := strings.TrimSuffix(strings.SplitN(low, "?", 2)[0], "/")
	own := ownURL(u)
	switch {
	case own && isImageURL(u):
		return linkImage, u
	case own && strings.HasSuffix(path, "/portfolio/nus"):
		return linkHere, "case"
	case own && strings.HasSuffix(path, "/chu"):
		return linkHere, paperGemtext
	case own && strings.HasSuffix(path, ".gmi"):
		return linkHere, u
	case own && (strings.Contains(path, ".com/cli/") || strings.HasSuffix(path, ".com/cli")):
		return linkHere, u
	case path == nusReleases:
		return linkDownloads, u
	}
	// GitHub: a repository opens in the source browser, a file reads here.
	if strings.HasPrefix(low, "https://github.com/") {
		parts := strings.Split(strings.Trim(strings.SplitN(u[len("https://github.com/"):], "?", 2)[0], "/"), "/")
		switch {
		case len(parts) == 2:
			return linkSource, parts[0] + "/" + parts[1]
		case len(parts) >= 5 && parts[2] == "blob":
			return linkHere, "gh:" + parts[0] + "/" + parts[1] + "@" + parts[3] + ":" + strings.Join(parts[4:], "/")
		case len(parts) >= 4 && parts[2] == "tree":
			return linkSource, parts[0] + "/" + parts[1] + "@" + parts[3] + ":" + strings.Join(parts[4:], "/")
		}
	}
	for _, ext := range []string{".pdf", ".zip", ".dmg", ".exe", ".deb", ".tar.gz", ".txt"} {
		if strings.HasSuffix(path, ext) {
			return linkFile, u
		}
	}
	return linkWeb, u
}

// ── rendering a document ─────────────────────────────────────────────────

type docLink struct {
	label, url string
	kind       linkKind
	target     string
	first      int      // first line of the label
	plain      []string // unstyled label lines, for drawing the focus
}

type rendered struct {
	plates    []plateLayout
	lines     []string
	links     []docLink
	blockRows []int // semantic block starts; retained across reflow
}

func renderDoc(blocks []gemBlock, width, accent int) rendered {
	return renderDocWithPrints(blocks, width, accent, 0)
}
func renderDocWithPrints(blocks []gemBlock, width, accent, printHeight int) rendered {
	var r rendered
	add := func(s string) { r.lines = append(r.lines, s) }
	// Long unbroken words (for instance program identifiers) must not
	// trigger a terminal soft wrap. Split before adding the ANSI styling.
	prose := func(text string, w int, prefix, suffix string) {
		for _, line := range wrapWords(text, w, "", "") {
			for _, part := range hardWrap(line, w) {
				add(prefix + part + suffix)
			}
		}
	}
	for _, b := range blocks {
		r.blockRows = append(r.blockRows, len(r.lines))
		if b.plate != nil && printHeight > 0 {
			p := fitPlate(b.plate, width, printHeight, len(r.lines))
			r.plates = append(r.plates, p)
			for range p.rows {
				add(" ")
			}
			continue
		}
		switch b.kind {
		case "blank":
			if len(r.lines) > 0 && r.lines[len(r.lines)-1] != "" {
				add("")
			}
		case "title":
			prose(b.text, width, sgrBold, sgrReset)
		case "head":
			add(fg(accent) + "■ " + sgrReset + sgrBold + strings.ToUpper(clip(b.text, width-2)) + sgrReset)
		case "sub":
			add(sgrBold + clip(b.text, width) + sgrReset)
		case "text":
			prose(b.text, width, "", "")
		case "plain":
			indent := b.text[:len(b.text)-len(strings.TrimLeft(b.text, " "))]
			if len(indent) > width/2 {
				indent = indent[:width/2]
			}
			for _, l := range wrapWords(strings.TrimSpace(b.text), width, indent, indent+"  ") {
				add(l)
			}
		case "item":
			for i, l := range wrapWords(b.text, width-2, "", "") {
				if i == 0 {
					add(fg(accent) + "• " + sgrReset + l)
				} else {
					add("  " + l)
				}
			}
		case "quote":
			prose(b.text, width-2, fg(accent)+"│ "+sgrReset+sgrItalic, sgrReset)
		case "pre":
			// "command   what it does" that doesn't fit: the command, then its words under it.
			if utf8.RuneCountInString(b.text) > width-2 {
				if gap := preGap.FindStringIndex(b.text); gap != nil && gap[0] > 0 {
					add(bg(colCode) + fg(colGold) + " " + clip(b.text[:gap[0]], width-2) + " " + sgrReset)
					for _, l := range wrapWords(strings.TrimSpace(b.text[gap[1]:]), width-2, "", "") {
						add("  " + l)
					}
					break
				}
			}
			add(bg(colCode) + fg(colGold) + " " + clip(b.text, width-2) + " " + sgrReset)
		case "code": // a line of source: kept whole, cut at the edge
			add(clip(b.text, width))
		case "link":
			kind, target := classifyLink(b.url)
			dl := docLink{label: b.text, url: b.url, kind: kind, target: target, first: len(r.lines)}
			for i, l := range wrapWords(b.text, width-2, "", "") {
				prefix := linkMarks[kind] + " "
				if i > 0 {
					prefix = "  "
				}
				dl.plain = append(dl.plain, prefix+l)
				if strings.HasPrefix(b.url, "letter:") {
					add(fg(accent) + prefix + sgrReset + sgrUnder + l + sgrReset)
				} else {
					add(fg(accent) + prefix + sgrReset + link(b.url, sgrUnder+l+sgrReset))
				}
			}
			r.links = append(r.links, dl)
		}
	}
	for len(r.lines) > 0 && r.lines[len(r.lines)-1] == "" {
		r.lines = r.lines[:len(r.lines)-1]
	}
	return r
}
