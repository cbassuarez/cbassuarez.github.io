package main

// The live pieces (the board, what's happening now), nus's downloads, and
// reading text from the site. Everything here runs in the background (see
// tuiModel.async), so a slow answer never holds a key.

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

var siteTextClient = &http.Client{Timeout: 8 * time.Second}

// fetchSiteText reads a text page from cbassuarez.com (a .gmi, or /cli/...).
func fetchSiteText(raw string) (string, error) {
	if !ownURL(raw) {
		return "", fmt.Errorf("not on cbassuarez.com")
	}
	req, err := http.NewRequest("GET", raw, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/gemini, text/plain")
	resp, err := siteTextClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return string(body), err
}

// liveSummary is what's happening right now, for the live surfaces page.
func liveSummary(c *Content) string {
	room := strings.TrimSpace(strings.SplitN(c.renderRoom(), "\n", 2)[0])
	posts := strings.Count(c.RenderBoard(), "\n  20") // one dated line per post
	return fmt.Sprintf("%s The board has %d line%s up.", room, posts, plural(posts))
}

// boardScreen: the board's lines, with leaving one right there.
func boardScreen(base *screen, c *Content) *screen {
	base.items = []listItem{
		{key: "▶", label: tuiText.LeaveLine, detail: tuiText.LeaveLineDetail, enter: func(m *tuiModel) { m.intent = &tuiIntent{kind: "post"} }},
	}
	// The board's own text ends by telling ssh users how to post; here the row above does that.
	var lines []string
	for _, l := range strings.Split(c.RenderBoard(), "\n") {
		if !strings.HasPrefix(strings.TrimSpace(l), "leave a line:") {
			lines = append(lines, l)
		}
	}
	base.tail = plainBlocks(strings.Join(lines, "\n"))
	return base
}

// ── nus downloads, per platform ──────────────────────────────────────────

type releaseAsset struct {
	Name string `json:"name"`
	Size int64  `json:"size"`
	URL  string `json:"browser_download_url"`
}

type release struct {
	Tag       string         `json:"tag_name"`
	Published string         `json:"published_at"`
	HTMLURL   string         `json:"html_url"`
	Assets    []releaseAsset `json:"assets"`
}

var releaseCache = struct {
	sync.Mutex
	at  time.Time
	rel *release
}{}

func latestNusRelease() (*release, error) {
	releaseCache.Lock()
	defer releaseCache.Unlock()
	if releaseCache.rel != nil && time.Since(releaseCache.at) < 10*time.Minute {
		return releaseCache.rel, nil
	}
	// /releases/latest skips pre-releases, and every nus release is a preview.
	var rels []release
	if err := githubJSON("https://api.github.com/repos/cbassuarez/nus/releases?per_page=1", &rels); err != nil || len(rels) == 0 {
		return nil, fmt.Errorf("no release")
	}
	releaseCache.rel, releaseCache.at = &rels[0], time.Now()
	return releaseCache.rel, nil
}

// downloadsScreen: one row per build, grouped by platform; enter gives the
// command that downloads it.
func downloadsScreen(base *screen) (*screen, string) {
	rel, err := latestNusRelease()
	if err != nil {
		return nil, tuiText.Unreachable
	}
	base.title = fmt.Sprintf("nus %s · downloads", rel.Tag)
	base.head = []gemBlock{{kind: "text", text: fmt.Sprintf(tuiText.DownloadsHead, day(rel.Published))}}
	var sums string
	groups := []struct{ name, match string }{{"macOS", "macos"}, {"Windows", "windows"}, {"Linux", "linux"}, {"Debian, Ubuntu", ".deb"}}
	for _, a := range rel.Assets {
		if a.Name == "SHA256SUMS.txt" {
			sums = a.URL
		}
	}
	for _, g := range groups {
		for _, a := range rel.Assets {
			name := strings.ToLower(a.Name)
			if !strings.Contains(name, g.match) || (g.match == "linux" && strings.HasSuffix(name, ".deb")) {
				continue
			}
			l := docLink{label: a.Name, url: a.URL, kind: linkFile, target: a.URL}
			base.items = append(base.items, listItem{
				key: "↓", label: g.name + " · " + a.Name, note: fmt.Sprintf("%d MB", (a.Size+(1<<19))>>20),
				detail: tuiText.FileDetail, link: &l,
			})
		}
	}
	if sums != "" {
		base.tail = []gemBlock{{kind: "text", text: tuiText.VerifyHint},
			{kind: "pre", text: "curl -LO " + sums},
			{kind: "pre", text: "shasum -a 256 -c SHA256SUMS.txt --ignore-missing"}}
	}
	return base, ""
}

// ── GitHub, gently: answers are cached, and a refusal is said plainly ─────

var githubClient = &http.Client{Timeout: 10 * time.Second}

type cached struct {
	at   time.Time
	body []byte
}

var githubCache = struct {
	sync.Mutex
	m map[string]cached
}{m: map[string]cached{}}

// githubGet fetches a GitHub URL (API or raw), keeping answers for ttl.
func githubGet(url string, ttl time.Duration, limit int64) ([]byte, error) {
	githubCache.Lock()
	if c, ok := githubCache.m[url]; ok && time.Since(c.at) < ttl {
		githubCache.Unlock()
		return c.body, nil
	}
	githubCache.Unlock()
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", userAgent)
	if strings.HasPrefix(url, "https://api.github.com/") {
		req.Header.Set("Accept", "application/vnd.github+json")
	}
	resp, err := githubClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == 403 || resp.StatusCode == 429 {
		return nil, errRateLimited
	}
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit))
	if err != nil {
		return nil, err
	}
	githubCache.Lock()
	if len(githubCache.m) > 400 { // a crude bound: start over
		githubCache.m = map[string]cached{}
	}
	githubCache.m[url] = cached{time.Now(), body}
	githubCache.Unlock()
	return body, nil
}

var errRateLimited = fmt.Errorf("GitHub asked us to wait")

func githubJSON(url string, v any) error {
	body, err := githubGet(url, 10*time.Minute, 8<<20)
	if err != nil {
		return err
	}
	return json.Unmarshal(body, v)
}
