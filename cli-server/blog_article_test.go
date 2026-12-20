package main

import (
	"errors"
	"os"
	"strings"
	"testing"
	"testing/iotest"
	"unicode"
)

func TestBlogArticlePublishedPages(t *testing.T) {
	for _, tc := range []struct {
		file, title string
		want        []string
	}{
		{"index", "on New York and the meaning of ‘continue.’", []string{
			"from immediacy to immanence, and what becomes of the personal computer",
			"Say we find out tomorrow", "My agent and I", "“none of this is written”", "* * *[2]",
			"The Bowery", "“in the past tense”", "A → B → C → A", "On day 02", "with 12 in the center.", "to hold on to the banister.",
			"Notes", "[1] Among the jobs", "Both blue | A D | A | F | B", "[10] The last two systems",
		}},
		{"zeroth-order", "What can we observe with a switch?", []string{
			"Abstract", "1. Introduction", "Figure 1.", "C of r equals q to the power", "q times m choose r", "Table 1.",
			"Initial display | 9,445 | 354,810", "q^(−k(m+2−k))", "7. Discussion", "Data and code availability",
			"Notes", "[11] Dong and Yang", "Bibliography", "Turner, Andrew James",
		}},
	} {
		t.Run(tc.file, func(t *testing.T) {
			f, err := os.Open("../public/blog/continue/" + tc.file + ".html")
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			blocks, err := parseBlogArticle(f)
			if err != nil {
				t.Fatal(err)
			}
			if blocks[0].kind != "title" || blocks[0].text != tc.title {
				t.Fatalf("unexpected title %#v", blocks[0])
			}
			var lines []string
			for _, b := range blocks {
				if b.url != "" || strings.IndexFunc(b.text, unicode.IsControl) != -1 {
					t.Fatal("unexpected link or control in document")
				}
				lines = append(lines, b.text)
			}
			text := strings.Join(lines, "\n")
			for _, bad := range []string{"base64,", "walk-play", "needs JavaScript", "↩", "Code and results · ZIP", "document.getElementById"} {
				if strings.Contains(text, bad) {
					t.Errorf("page chrome in article: %q", bad)
				}
			}
			for _, want := range tc.want {
				_, rest, ok := strings.Cut(text, want)
				if !ok {
					t.Fatalf("missing or misplaced %q", want)
				}
				text = rest
			}
		})
	}
}

func TestBlogArticleUnusablePage(t *testing.T) {
	for _, src := range []string{"<main><h1>Blog</h1></main>", "<article><p>Missing title</p>", "<article><h1>Empty</h1><p hidden>Hidden</p>"} {
		if _, err := parseBlogArticle(strings.NewReader(src)); err == nil {
			t.Errorf("accepted %q", src)
		}
	}
	fail := errors.New("interrupted response")
	if _, err := parseBlogArticle(iotest.ErrReader(fail)); !errors.Is(err, fail) {
		t.Fatalf("read error: %v", err)
	}
}

func TestBlogArticleEscapes(t *testing.T) {
	html := "<article><h1>Page</h1><p>Eat <a href='data:text/plain,secret'>A&amp;B</a>.<script>secret</script> <span aria-hidden='true'>secret</span>\x1b[2J</p><nav>secret</nav></article>"
	blocks, err := parseBlogArticle(strings.NewReader(html))
	if err != nil {
		t.Fatal(err)
	}
	if len(blocks) != 3 || !strings.HasPrefix(blocks[2].text, "Eat A&B.") || strings.ContainsAny(blocks[2].text, "\x1b\n\r") || strings.Contains(blocks[2].text, "secret") {
		t.Fatalf("unexpected blocks: %#v", blocks)
	}
}
