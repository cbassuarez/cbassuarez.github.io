package main

// Gemtext → terminal text, for `ssh ssh.cbassuarez.com portfolio`. Mirrors
// workers/seb-feed/src/cli/gemtext.js; both are checked against
// testdata/gemtext so curl and ssh print the same thing.

import (
	"regexp"
	"strings"
	"unicode/utf8"
)

const (
	gemtextWidth = 72
	geminiHost   = "gemini://gemini.cbassuarez.com"
)

var (
	spaceRun   = regexp.MustCompile(`\s+`)
	blankLines = regexp.MustCompile(`\n{3,}`)
)

func wrapWords(text string, width int, firstIndent, restIndent string) []string {
	var lines []string
	line := firstIndent
	hasWord := false
	for _, word := range spaceRun.Split(strings.TrimSpace(text), -1) {
		if word == "" {
			continue
		}
		candidate := line + word
		if hasWord {
			candidate = line + " " + word
		}
		if hasWord && utf8.RuneCountInString(candidate) > width {
			lines = append(lines, line)
			line = restIndent + word
		} else {
			line = candidate
		}
		hasWord = true
	}
	if hasWord {
		lines = append(lines, line)
	}
	return lines
}

// heading wraps like a paragraph and is underlined to its longest line.
func heading(text, char string) []string {
	lines := wrapWords(text, gemtextWidth, "", "")
	if char == "" {
		return lines
	}
	longest := 0
	for _, l := range lines {
		if n := utf8.RuneCountInString(l); n > longest {
			longest = n
		}
	}
	return append(lines, strings.Repeat(char, longest))
}

func gemtextToText(source string) string {
	var out []string
	pre := false
	for _, raw := range strings.Split(strings.ReplaceAll(source, "\r", ""), "\n") {
		if strings.HasPrefix(raw, "```") {
			pre = !pre
			continue
		}
		if pre {
			out = append(out, raw)
			continue
		}
		line := strings.TrimRight(raw, " \t")
		switch {
		case line == "":
			out = append(out, "")
		case strings.HasPrefix(line, "### "):
			out = append(out, heading(strings.TrimSpace(line[4:]), "")...)
		case strings.HasPrefix(line, "## "):
			out = append(out, heading(strings.TrimSpace(line[3:]), "-")...)
		case strings.HasPrefix(line, "# "):
			out = append(out, heading(strings.TrimSpace(line[2:]), "=")...)
		case strings.HasPrefix(line, "=>"):
			fields := spaceRun.Split(strings.TrimSpace(line[2:]), -1)
			target := fields[0]
			if strings.HasPrefix(target, "/") {
				target = geminiHost + target
			}
			if len(fields) > 1 {
				out = append(out, wrapWords(strings.Join(fields[1:], " "), gemtextWidth, "  ", "  ")...)
				out = append(out, "    "+target)
			} else {
				out = append(out, "  "+target)
			}
		case strings.HasPrefix(line, "* "):
			out = append(out, wrapWords(line[2:], gemtextWidth, "  • ", "    ")...)
		case strings.HasPrefix(line, ">"):
			out = append(out, wrapWords(strings.TrimSpace(line[1:]), gemtextWidth, "  | ", "  | ")...)
		default:
			out = append(out, wrapWords(line, gemtextWidth, "", "")...)
		}
	}
	text := blankLines.ReplaceAllString(strings.Join(out, "\n"), "\n\n")
	return strings.TrimSpace(text) + "\n"
}
