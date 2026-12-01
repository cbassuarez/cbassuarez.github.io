package main

// The source browser: a project's repository, read inside the TUI. The
// description and last push, the README, recent commits, then folders and
// files as menu rows. Trees come from the GitHub API (cached for hours, so a
// busy day stays well inside its limits); files come from
// raw.githubusercontent.com.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"path"
	"regexp"
	"sort"
	"strings"
	"time"
)

type repoInfo struct {
	Name          string `json:"name"`
	FullName      string `json:"full_name"`
	Description   string `json:"description"`
	DefaultBranch string `json:"default_branch"`
	PushedAt      string `json:"pushed_at"`
	Language      string `json:"language"`
	HTMLURL       string `json:"html_url"`
	License       *struct {
		SPDX string `json:"spdx_id"`
	} `json:"license"`
}

type treeEntry struct {
	Path string `json:"path"`
	Type string `json:"type"` // blob or tree
	Size int64  `json:"size"`
}

type repoTree struct {
	Tree      []treeEntry `json:"tree"`
	Truncated bool        `json:"truncated"`
}

// parseRepoTarget splits "owner/repo" or "owner/repo@ref:path".
func parseRepoTarget(t string) (repo, ref, dir string) {
	repo = t
	if i := strings.Index(t, "@"); i >= 0 {
		repo, ref = t[:i], t[i+1:]
		if j := strings.Index(ref, ":"); j >= 0 {
			ref, dir = ref[:j], strings.Trim(ref[j+1:], "/")
		}
	}
	return repo, ref, dir
}

func sourceErr(err error) string {
	if err == errRateLimited {
		return tuiText.RateLimited
	}
	return tuiText.Unreachable
}

func fetchRepo(repo, ref string) (*repoInfo, *repoTree, string, error) {
	var info repoInfo
	if err := githubJSON("https://api.github.com/repos/"+repo, &info); err != nil {
		return nil, nil, "", err
	}
	if ref == "" {
		ref = info.DefaultBranch
	}
	body, err := githubGet("https://api.github.com/repos/"+repo+"/git/trees/"+ref+"?recursive=1", 6*time.Hour, 32<<20)
	if err != nil {
		return nil, nil, "", err
	}
	var tr repoTree
	if err := json.Unmarshal(body, &tr); err != nil {
		return nil, nil, "", err
	}
	return &info, &tr, ref, nil
}

// sourceScreen opens a repository at a folder.
func sourceScreen(base *screen, target string) (*screen, string) {
	repo, ref, dir := parseRepoTarget(target)
	info, tr, ref, err := fetchRepo(repo, ref)
	if err != nil {
		return nil, sourceErr(err)
	}
	return dirScreen(base, info, tr, ref, dir), ""
}

func ago(stamp string) string {
	t, err := time.Parse(time.RFC3339, stamp)
	if err != nil {
		return ""
	}
	d := time.Since(t)
	switch {
	case d < time.Hour:
		return fmt.Sprintf("%d minutes ago", int(d.Minutes()))
	case d < 48*time.Hour:
		return fmt.Sprintf("%d hours ago", int(d.Hours()))
	case d < 60*24*time.Hour:
		return fmt.Sprintf("%d days ago", int(d.Hours()/24))
	}
	return t.Format("2 Jan 2006")
}

func sizeNote(n int64) string {
	switch {
	case n < 1024:
		return fmt.Sprintf("%d B", n)
	case n < 1<<20:
		return fmt.Sprintf("%d KB", (n+512)>>10)
	}
	return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
}

// dirScreen: one folder of the repository as a menu. Folders first, then files.
func dirScreen(base *screen, info *repoInfo, tr *repoTree, ref, dir string) *screen {
	s := &screen{kind: "list", accent: base.accent, proj: base.proj}
	s.title = info.Name + " · source"
	if dir != "" {
		s.title += " · " + dir
	}
	if dir == "" {
		facts := []string{ref}
		if when := ago(info.PushedAt); when != "" {
			facts = append(facts, "last push "+when)
		}
		if info.Language != "" {
			facts = append(facts, info.Language)
		}
		if info.License != nil && info.License.SPDX != "" && info.License.SPDX != "NOASSERTION" {
			facts = append(facts, info.License.SPDX)
		}
		if info.Description != "" {
			s.head = append(s.head, gemBlock{kind: "text", text: info.Description})
		}
		s.head = append(s.head, gemBlock{kind: "text", text: strings.Join(facts, " · ")})
	}
	prefix := ""
	if dir != "" {
		prefix = dir + "/"
	}
	var dirs, files []treeEntry
	var readme string
	for _, e := range tr.Tree {
		if !strings.HasPrefix(e.Path, prefix) {
			continue
		}
		rest := e.Path[len(prefix):]
		if rest == "" || strings.Contains(rest, "/") {
			continue
		}
		if e.Type == "tree" {
			dirs = append(dirs, e)
		} else {
			files = append(files, e)
			if strings.EqualFold(rest, "README.md") || (readme == "" && strings.HasPrefix(strings.ToUpper(rest), "README")) {
				readme = e.Path
			}
		}
	}
	sort.Slice(dirs, func(i, j int) bool { return strings.ToLower(dirs[i].Path) < strings.ToLower(dirs[j].Path) })
	sort.Slice(files, func(i, j int) bool { return strings.ToLower(files[i].Path) < strings.ToLower(files[j].Path) })
	repo := info.FullName
	if readme != "" {
		p := readme
		s.items = append(s.items, listItem{key: "→", label: path.Base(readme), detail: tuiText.ReadmeDetail, enter: func(m *tuiModel) {
			sc := m.sub("doc", info.Name+" · "+path.Base(p))
			m.async(path.Base(p), func() (*screen, string) { return sourceFileScreen(sc, repo+"@"+ref+":"+p) })
		}})
	}
	if dir == "" {
		s.items = append(s.items, listItem{key: "→", label: tuiText.CommitsLabel, detail: tuiText.CommitsDetail, enter: func(m *tuiModel) {
			sc := m.sub("doc", info.Name+" · "+tuiText.CommitsLabel)
			m.async(tuiText.CommitsLabel, func() (*screen, string) { return commitsScreen(sc, repo, ref) })
		}})
	}
	for _, d := range dirs {
		d := d
		s.items = append(s.items, listItem{key: "▸", label: path.Base(d.Path) + "/", detail: tuiText.FolderDetail, enter: func(m *tuiModel) {
			m.push(dirScreen(m.top(), info, tr, ref, d.Path))
		}})
	}
	for _, f := range files {
		f := f
		if f.Path == readme {
			continue
		}
		s.items = append(s.items, listItem{key: "·", label: path.Base(f.Path), note: sizeNote(f.Size), enter: func(m *tuiModel) {
			if isBinaryPath(f.Path) || f.Size > 400<<10 {
				l := docLink{label: f.Path, url: info.HTMLURL + "/blob/" + ref + "/" + f.Path, kind: linkWeb}
				sc := m.sub("info", tuiText.WebTitle)
				sc.info = l
				m.push(sc)
				m.status = tuiText.TooBigHere
				return
			}
			sc := m.sub("doc", info.Name+" · "+f.Path)
			m.async(path.Base(f.Path), func() (*screen, string) { return sourceFileScreen(sc, repo+"@"+ref+":"+f.Path) })
		}})
	}
	if tr.Truncated {
		s.tail = []gemBlock{{kind: "text", text: tuiText.TreeTruncated}}
	}
	return s
}

var binaryExt = regexp.MustCompile(`(?i)\.(png|jpe?g|gif|webp|ico|icns|bmp|tiff?|psd|pdf|zip|gz|tgz|xz|7z|dmg|exe|msi|deb|wasm|so|dylib|a|o|ttf|otf|woff2?|mp[34]|mov|m4a|wav|aif+|flac|ogg|blend|sketch|fig|bin|dat|db|sqlite)$`)

func isBinaryPath(p string) bool { return binaryExt.MatchString(p) }

// sourceFileScreen reads one file from the repository: Markdown as text,
// everything else as numbered lines.
func sourceFileScreen(s *screen, target string) (*screen, string) {
	repo, ref, p := parseRepoTarget(target)
	if ref == "" {
		var info repoInfo
		if err := githubJSON("https://api.github.com/repos/"+repo, &info); err != nil {
			return nil, sourceErr(err)
		}
		ref = info.DefaultBranch
	}
	body, err := githubGet("https://raw.githubusercontent.com/"+repo+"/"+ref+"/"+p, time.Hour, 400<<10)
	if err != nil {
		return nil, sourceErr(err)
	}
	if bytes.IndexByte(body[:min(len(body), 8000)], 0) >= 0 {
		return nil, tuiText.TooBigHere
	}
	text := strings.ReplaceAll(string(body), "\r", "")
	if strings.HasSuffix(strings.ToLower(p), ".md") {
		s.blocks = markdownBlocks(text)
	} else {
		lines := strings.Split(strings.TrimRight(text, "\n"), "\n")
		for i, l := range lines {
			s.blocks = append(s.blocks, gemBlock{kind: "code", text: fmt.Sprintf("%4d  %s", i+1, strings.ReplaceAll(l, "\t", "    "))})
		}
	}
	return s, ""
}

// commitsScreen: the latest commits on the branch, newest first.
func commitsScreen(s *screen, repo, ref string) (*screen, string) {
	var commits []struct {
		SHA    string `json:"sha"`
		Commit struct {
			Message string `json:"message"`
			Author  struct {
				Date string `json:"date"`
			} `json:"author"`
		} `json:"commit"`
	}
	if err := githubJSON("https://api.github.com/repos/"+repo+"/commits?per_page=20&sha="+ref, &commits); err != nil {
		return nil, sourceErr(err)
	}
	for _, c := range commits {
		subject := strings.SplitN(c.Commit.Message, "\n", 2)[0]
		s.blocks = append(s.blocks, gemBlock{kind: "item", text: c.SHA[:7] + "  " + ago(c.Commit.Author.Date) + "  " + subject})
	}
	return s, ""
}

var (
	mdImage   = regexp.MustCompile(`!\[[^\]]*\]\([^)]*\)`)
	mdEmpty   = regexp.MustCompile(`\[\s*\]\([^)]*\)`)
	mdLink    = regexp.MustCompile(`\[([^\]]+)\]\(([^)\s]+)[^)]*\)`)
	mdTag     = regexp.MustCompile(`<[^>]+>`)
	mdEmph    = regexp.MustCompile("(\\*\\*|__|`)")
	mdOrdered = regexp.MustCompile(`^\d+\.\s+`)
)

// markdownBlocks reads a README well enough in a terminal: headings, lists,
// quotes and code kept; images, badges and HTML dropped; links as their text.
func markdownBlocks(md string) []gemBlock {
	var out []gemBlock
	var para []string
	flush := func() {
		if len(para) > 0 {
			out = append(out, gemBlock{kind: "text", text: strings.Join(para, " ")})
			para = nil
		}
	}
	clean := func(s string) string {
		s = mdImage.ReplaceAllString(s, "")
		s = mdEmpty.ReplaceAllString(s, "")
		s = mdLink.ReplaceAllString(s, "$1")
		s = mdTag.ReplaceAllString(s, "")
		s = mdEmph.ReplaceAllString(s, "")
		return strings.TrimSpace(s)
	}
	fence := false
	for _, raw := range strings.Split(md, "\n") {
		if strings.HasPrefix(strings.TrimSpace(raw), "```") {
			flush()
			fence = !fence
			continue
		}
		if fence {
			out = append(out, gemBlock{kind: "pre", text: raw})
			continue
		}
		line := strings.TrimSpace(raw)
		switch {
		case line == "":
			flush()
			out = append(out, gemBlock{kind: "blank"})
		case strings.HasPrefix(line, "#"):
			flush()
			level := len(line) - len(strings.TrimLeft(line, "#"))
			text := clean(strings.TrimLeft(line, "# "))
			if text == "" {
				continue
			}
			if level <= 2 {
				out = append(out, gemBlock{kind: "blank"}, gemBlock{kind: "head", text: text})
			} else {
				out = append(out, gemBlock{kind: "sub", text: text})
			}
		case strings.HasPrefix(line, "- ") || strings.HasPrefix(line, "* ") || mdOrdered.MatchString(line):
			flush()
			text := clean(mdOrdered.ReplaceAllString(strings.TrimLeft(line, "-* "), ""))
			if text != "" {
				out = append(out, gemBlock{kind: "item", text: text})
			}
		case strings.HasPrefix(line, ">"):
			flush()
			out = append(out, gemBlock{kind: "quote", text: clean(strings.TrimLeft(line, "> "))})
		case strings.HasPrefix(line, "|"):
			flush()
			if strings.Trim(line, "|-: ") == "" {
				continue // the table's rule
			}
			cells := strings.Split(strings.Trim(line, "|"), "|")
			for i := range cells {
				cells[i] = clean(cells[i])
			}
			out = append(out, gemBlock{kind: "plain", text: strings.Join(cells, " · ")})
		default:
			if text := clean(line); text != "" {
				para = append(para, text)
			}
		}
	}
	flush()
	// Collapse runs of blank lines that dropped images and badges leave behind.
	var tidy []gemBlock
	for _, b := range out {
		if b.kind == "blank" && (len(tidy) == 0 || tidy[len(tidy)-1].kind == "blank") {
			continue
		}
		tidy = append(tidy, b)
	}
	return tidy
}
