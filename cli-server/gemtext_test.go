package main

import (
	"os"
	"strings"
	"testing"
	"unicode/utf8"
)

// Same fixture as workers/seb-feed/test/cli.gemtext.test.js.
func TestGemtextMatchesSharedFixture(t *testing.T) {
	src, err := os.ReadFile("testdata/gemtext/sample.gmi")
	if err != nil {
		t.Fatal(err)
	}
	want, err := os.ReadFile("testdata/gemtext/sample.txt")
	if err != nil {
		t.Fatal(err)
	}
	got := gemtextToText(string(src))
	if got != string(want) {
		t.Fatalf("ssh and curl would differ.\n--- got\n%s\n--- want\n%s", got, want)
	}
	for _, line := range strings.Split(got, "\n") {
		if utf8.RuneCountInString(line) > gemtextWidth {
			t.Errorf("line wider than %d: %q", gemtextWidth, line)
		}
	}
}
