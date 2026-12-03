package main

import (
	"encoding/json"
	"reflect"
	"strconv"
	"strings"
	"testing"
)

func checkAuthoredArtwork(t *testing.T, heading string, d *markData) {
	t.Helper()
	if d == nil || len(d.Levels) < 2 {
		t.Fatalf("%s: missing reveal frames", heading)
	}
	for _, rows := range markSizes {
		frames := d.Sizes[strconv.Itoa(rows)]
		if len(frames) != len(d.Levels) {
			t.Fatalf("%s/%d: wrong frame count", heading, rows)
		}
		for _, frame := range frames {
			if len(frame) != rows {
				t.Fatalf("%s/%d: wrong drawing height", heading, rows)
			}
			if artWidth(frame) > 24 {
				t.Fatalf("%s/%d exceeds24columns", heading, rows)
			}
			if strings.TrimSpace(strings.Join(frame, "")) == "" {
				t.Fatalf("%s/%d: blank artwork", heading, rows)
			}
			for _, line := range frame {
				for _, b := range []byte(line) {
					if b < 32 || b > 126 {
						t.Fatalf("%s/%d: nonASCII/control byte%d", heading, rows, b)
					}
				}
			}
		}
		if reflect.DeepEqual(frames[0], frames[len(frames)-1]) {
			t.Fatalf("%s/%d: selection has no finite reveal", heading, rows)
		}
	}
}

func TestAuthoredArtworkCoversEveryPortfolioHeading(t *testing.T) {
	p, _ := loadPortfolio(t)
	for _, section := range parseGemDoc(p).sections {
		checkAuthoredArtwork(t, section.heading, authoredMark(section.heading))
	}
}
func TestAuthoredIllustrationsAreDistinct(t *testing.T) {
	seen := map[string]string{}
	for _, heading := range []string{"Ideum ·2026", "cybernetics research ·2026", "live surfaces", "reach me"} {
		d := authoredMark(heading)
		checkAuthoredArtwork(t, heading, d)
		frames := d.Sizes["6"]
		full := strings.Join(frames[len(frames)-1], "\n")
		if old, ok := seen[full]; ok {
			t.Fatalf("%s and%s share an unrelated illustration", heading, old)
		}
		seen[full] = heading
	}
}
func TestAuthoredFutureWordmarkReadableAndDeterministic(t *testing.T) {
	const heading = "future instrument · 2027"
	first, again := authoredMark(heading), authoredMark(heading)
	checkAuthoredArtwork(t, heading, first)
	if !reflect.DeepEqual(first, again) {
		t.Fatal("future project artwork changes between visits")
	}
	for _, rows := range markSizes {
		frames := first.Sizes[strconv.Itoa(rows)]
		if !strings.Contains(strings.Join(frames[len(frames)-1], ""), "FUTURE INSTRUMENT") {
			t.Fatal("future wordmark cannot be read")
		}
	}
	for _, heading := range []string{"新作 ·2027", strings.Repeat("very long future heading ", 100), ""} {
		checkAuthoredArtwork(t, heading, authoredMark(heading))
	}
}
func TestExistingLogosKeepOriginalEmbeddedArtwork(t *testing.T) {
	for _, entry := range markNames {
		raw, err := markFS.ReadFile("marks/" + entry.name + ".json")
		if err != nil {
			t.Fatal(err)
		}
		var original markData
		if err := json.Unmarshal(raw, &original); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(loadMark(entry.prefix+" · 2026"), &original) {
			t.Fatalf("%s brand artwork was replaced", entry.name)
		}
	}
}
func TestEveryPortfolioSectionHasIntegratedArtwork(t *testing.T) {
	p, _ := loadPortfolio(t)
	sections := parseGemDoc(p).sections
	for _, size := range []int{64, 80, 120, 200} {
		marks := newMarks(sections, size)
		if marks == nil {
			t.Fatalf("width%d: missing portfolio artwork column", size)
		}
		if len(marks.frames) != len(sections) {
			t.Fatalf("width%d: only%d of%d portfolio sections have artwork", size, len(marks.frames), len(sections))
		}
		for i, section := range sections {
			if strings.TrimSpace(strings.Join(marks.lines(i, true), "")) == "" {
				t.Fatalf("%s missing atwidth%d", section.heading, size)
			}
		}
	}
}
