package main

import (
	"os"
	"strings"
	"testing"
)

func TestLetterEditionsKeepOneOpeningAndOfflineCopies(t *testing.T) {
	canonical, err := os.ReadFile("../public/.well-known/cli-letter.txt")
	if err != nil {
		t.Fatal(err)
	}
	worker, err := os.ReadFile("../workers/seb-feed/src/index.ts")
	if err != nil {
		t.Fatal(err)
	}
	if string(canonical) != FallbackLetter || !strings.Contains(string(worker), "const CLI_LETTER_FALLBACK = `"+string(canonical)+"`;") {
		t.Fatal("the canonical, Go and Worker offline letters must agree")
	}
	opening := letterOpening(string(canonical))
	if strings.Contains(opening, "ssh -t") || strings.Contains(opening, "from here:") || !strings.Contains(opening, "CONSTRUCTIONS") {
		t.Fatalf("the shared opening must stay prose: %q", opening)
	}
	if got := letterOpening("a letter with no menu\n"); got != "a letter with no menu" {
		t.Fatalf("a menu-free author's letter should remain readable: %q", got)
	}
}

func TestGeminiLetterHasCompleteNativeWorkVisit(t *testing.T) {
	c := NewContent("", "", "", "")
	opening := renderGeminiPage("letter", c)
	if !strings.Contains(opening, "=> /constructions ") || strings.Contains(opening, "\x1b") {
		t.Fatal("the letter needs a native, plain Gemtext path into the work")
	}
	for _, path := range []string{"/constructions", "/constructions.gmi", "/constructions/"} {
		response := geminiResponse(t, "gemini://localhost"+path, c)
		if !strings.HasPrefix(response, "20 text/gemini; charset=utf-8\r\n# CONSTRUCTIONS") {
			t.Fatalf("%s should open the native work reading: %q", path, response)
		}
		for _, want := range []string{letterPlateURL, "Practicum: CONSTRUCTIONS", "not a live control surface", "=> / back to the letter"} {
			if !strings.Contains(response, want) {
				t.Errorf("work visit lacks %q", want)
			}
		}
	}
	if strings.Contains(c.renderContact(), "answer most") || strings.Contains(c.renderContact(), "i read every one") {
		t.Fatal("contact instructions should describe the system, not promise an unverified receiving habit")
	}
}
