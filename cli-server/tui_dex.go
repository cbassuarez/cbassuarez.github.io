package main

// Dex, here: the catalog exactly as dexdsl.org publishes it
// (/data/catalog.entries.json): every commissioned artist, instrument and
// season, and the drone recordings. Each entry links to its page on the site.

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"
)

type dexEntry struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"`
	Title     string `json:"title_raw"`
	Performer string `json:"performer_raw"`
	Lookup    string `json:"lookup_raw"`
	Season    string `json:"season"`
	Href      string `json:"entry_href"`
	Status    string `json:"status"`
	SortKey   string `json:"sort_key"`
}

func init() { tools["dex"] = openDex }

// clean drops the zero-width joiners the site uses for hyphenation hints.
func clean(s string) string {
	return strings.Map(func(r rune) rune {
		switch r {
		case '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u00ad':
			return -1
		}
		return r
	}, s)
}

func openDex(m *tuiModel) {
	base := m.sub("list", "Dex · the library")
	m.async(base.title, func() (*screen, string) {
		body, err := githubGet("https://dexdsl.org/data/catalog.entries.json", time.Hour, 2<<20)
		if err != nil {
			return nil, tuiText.Unreachable
		}
		var cat struct {
			Entries []dexEntry `json:"entries"`
		}
		if json.Unmarshal(body, &cat) != nil {
			return nil, tuiText.Unreachable
		}
		entries := cat.Entries
		sort.SliceStable(entries, func(i, j int) bool { return entries[i].SortKey < entries[j].SortKey })
		artists, seasons := 0, map[string]bool{}
		for _, e := range entries {
			if e.Status != "" && e.Status != "active" {
				continue
			}
			label := clean(e.Title)
			if e.Performer != "" {
				label += " · " + clean(e.Performer)
				artists++
			}
			note := "drone recording"
			if e.Season != "" {
				note = "season " + strings.TrimPrefix(e.Season, "S")
				seasons[e.Season] = true
			}
			detail := fmt.Sprintf(tuiText.DexDetail, clean(e.Lookup))
			if e.Kind == "uav" {
				detail = fmt.Sprintf(tuiText.DexDroneDetail, clean(e.Lookup))
			}
			l := docLink{label: clean(e.Title), url: "https://dexdsl.org" + e.Href, kind: linkWeb}
			base.items = append(base.items, listItem{key: "·", label: label, note: note, detail: detail, link: &l})
		}
		base.head = []gemBlock{{kind: "text", text: fmt.Sprintf(tuiText.DexHead, artists, len(seasons))}}
		return base, ""
	})
}
