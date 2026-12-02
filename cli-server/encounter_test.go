package main

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestLetterHasOneSharedOpeningAndNativeGeminiChoices(t *testing.T) {
	canonical, err := os.ReadFile("../public/.well-known/cli-letter.txt")
	if err != nil {
		t.Fatal(err)
	}
	if string(canonical) != FallbackLetter {
		t.Fatal("the offline fallback has drifted from the canonical letter")
	}
	if !strings.Contains(string(canonical), "\nfrom here:\n") {
		t.Fatal("the shared prose needs its explicit protocol-menu boundary")
	}
	c := NewContent("", "", "", "")
	home := renderGeminiPage("letter", c)
	for _, want := range []string{"hello.", "over Gemini", "i'm seb.", "=> /portfolio", "=> /string", "=> /dm", "=> /mail", "client certificate"} {
		if !strings.Contains(home, want) {
			t.Errorf("Gemini home is missing %q", want)
		}
	}
	if strings.Contains(home, "ssh ssh.") || strings.Contains(home, "curl https:") || strings.Contains(home, "from the command line") {
		t.Fatal("Gemini home still presents the terminal command menu")
	}
	if strings.Count(home, "— seb") != 1 {
		t.Fatal("the native letter should sign off once")
	}
	for _, page := range []string{"help", "contact", "string"} {
		body := renderGeminiPage(page, c)
		if !strings.Contains(body, "=> /") {
			t.Errorf("%s needs a native way back", page)
		}
	}
	if !strings.Contains(renderGeminiPage("string", c), "this Gemini page is an introduction") {
		t.Fatal("String must not promise playing or live state over Gemini")
	}
}

func geminiResponse(t *testing.T, request string, c *Content) string {
	t.Helper()
	server, client := net.Pipe()
	defer client.Close()
	go handleGeminiConn(server, Config{GeminiHost: "localhost"}, c)
	if _, err := io.WriteString(client, request+"\r\n"); err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(client)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestGeminiMissingPageIsProtocolFailureWithRecovery(t *testing.T) {
	c := NewContent("", "", "", "")
	missing := geminiResponse(t, "gemini://localhost/no-such-page", c)
	if !strings.HasPrefix(missing, "51 ") || !strings.Contains(missing, "gemini://localhost/") {
		t.Fatalf("a missing page should identify failure and a way home: %q", missing)
	}
	if strings.Count(missing, "\r\n") != 1 || !strings.HasSuffix(missing, "\r\n") {
		t.Fatalf("a failure response has a status line, not an ignored document body: %q", missing)
	}
	for _, authority := range []string{"localhost:1967", "[::1]:1967"} {
		response := geminiResponse(t, "gemini://"+authority+"/no-such-page", c)
		if !strings.Contains(response, "gemini://"+authority+"/\r\n") {
			t.Errorf("recovery should preserve the entry address and port: %q", response)
		}
	}
	if response := geminiResponse(t, "gemini:///no-such-page", c); !strings.Contains(response, "gemini://localhost/\r\n") {
		t.Errorf("a request without an authority should recover to the configured host: %q", response)
	}
	for _, path := range []string{"", "/", "/letter", "/index.gmi"} {
		response := geminiResponse(t, "gemini://localhost"+path, c)
		if !strings.HasPrefix(response, "20 text/gemini; charset=utf-8\r\nhello.") {
			t.Errorf("%q should open the letter: %q", path, response)
		}
	}
}

func TestGeminiRetractionRequiresIdentityAndExplicitConfirmation(t *testing.T) {
	var calls int
	var received map[string]string
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "POST" || r.URL.Path != "/api/messages/delete" || r.Header.Get("X-Relay-Credential") != strings.Repeat("a", 64) {
			t.Errorf("wrong deletion request: %s %s, credential=%q", r.Method, r.URL.Path, r.Header.Get("X-Relay-Credential"))
		}
		if r.Header.Get("X-Relay-Signature") == "" {
			t.Error("deletion must use the signed relay")
		}
		_ = json.NewDecoder(r.Body).Decode(&received)
		io.WriteString(w, `{"ok":true}`)
	}))
	defer worker.Close()
	c := NewContent(worker.URL, "", "", "secret")
	withCert := Visitor{Surface: "gemini", Credential: strings.Repeat("a", 64)}
	for _, tc := range []struct {
		v     Visitor
		input string
		code  int
	}{
		{Visitor{Surface: "gemini"}, "delete", 60},
		{withCert, "", 10},
		{withCert, "cancel", 20},
	} {
		code, _, _, handled := geminiMessageRoute("/delete/board/abc123", tc.input, tc.v, c)
		if !handled || code != tc.code {
			t.Errorf("input %q, identity %v: got %d; want %d", tc.input, tc.v.CanReceiveReplies(), code, tc.code)
		}
	}
	if calls != 0 {
		t.Fatal("visiting/cancelling the retraction page must not delete anything")
	}
	code, _, body, _ := geminiMessageRoute("/delete/board/abc123", "delete", withCert, c)
	if calls != 1 || code != 20 || !strings.Contains(body, "gone.") || received["kind"] != "board" || received["id"] != "abc123" {
		t.Fatalf("confirmed retraction failed: calls=%d code=%d body=%q payload=%v", calls, code, body, received)
	}
}

func TestGeminiWritingKeepsCertificateActionsInGemini(t *testing.T) {
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/board":
			if r.Method == "POST" {
				io.WriteString(w, `{"id":"abc123","deletable":true}`)
			} else {
				io.WriteString(w, `{"posts":[]}`)
			}
		case "/api/mail":
			io.WriteString(w, `{"messages":[]}`)
		}
	}))
	defer worker.Close()
	c := NewContent(worker.URL, "", "", "secret")
	v := Visitor{Surface: "gemini", Credential: strings.Repeat("a", 64)}
	_, _, board, _ := geminiMessageRoute("/board", "", v, c)
	if strings.Contains(board, "ssh ssh.") || !strings.Contains(board, "=> /board/post") {
		t.Fatalf("board should offer a native post action: %q", board)
	}
	posted := c.PostBoard(v, "a small line")
	if !strings.Contains(posted, "=> /delete/board/abc123") || strings.Contains(posted, "ssh ssh.") {
		t.Fatalf("a certificate-authored post needs a certificate-native retraction: %q", posted)
	}
	if mail := c.RenderMail(v); !strings.Contains(mail, "this client certificate") {
		t.Fatalf("Gemini mail should explain its own identity: %q", mail)
	}
	for _, surface := range []string{"ssh", "gemini"} {
		v := Visitor{Surface: surface}
		prompt := dmPrompt(v)
		if !strings.Contains(prompt, "no "+replyIdentity(v)) || !strings.Contains(prompt, "email address") {
			t.Errorf("%s needs the reply condition before writing: %q", surface, prompt)
		}
	}
}

func TestWritingResultCanBeReadAndLeftInNarrowTerminal(t *testing.T) {
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 40, 12)
	result := "sent. only seb reads it.\n" + strings.Repeat("a line that needs room to read.\n", 12) + "check for a reply with the same key: ssh ssh.cbassuarez.com mail"
	m.showWriteResult(result)
	if m.top().kind != "doc" || m.status != "" {
		t.Fatal("the full result should be a document, not a clipped status")
	}
	var saved []string
	for _, block := range m.top().blocks {
		saved = append(saved, block.text)
	}
	if !strings.Contains(strings.Join(saved, "\n"), "check for a reply with the same key") {
		t.Fatal("the final reply instruction was lost")
	}
	checkFrame(t, m, "writing result")
	m.handle("G")
	if m.top().scroll == 0 {
		t.Fatal("a long result needs to be scrollable")
	}
	checkFrame(t, m, "writing result bottom")
	m.handle("\x1b")
	if m.top().kind != "home" {
		t.Fatal("back should return to the original visit")
	}
	m.showWriteResult(tuiText.NothingSent)
	if m.top().kind != "home" || m.status != tuiText.NothingSent {
		t.Fatal("cancelling should return without a result document")
	}
	m.handle("q")
	if !m.quit {
		t.Fatal("leave must remain available")
	}
}

func TestGeminiPortfolioHandsOffVirtualSSHLinks(t *testing.T) {
	fixture := "# the portfolio\n" +
		"=> ssh://portfolio@ssh.cbassuarez.com/tenney/scales walk a scale\n" +
		"=> ssh://portfolio@ssh.cbassuarez.com/dmosh mosh a clip\n" +
		"=> ssh://portfolio@ssh.cbassuarez.com/vpp run VPP\n" +
		"=> ssh://portfolio@ssh.cbassuarez.com/dex browse the library\n" +
		"=> https://tenney.app the app\n" +
		"=> /dm write to seb\n" +
		"=> gemini://example.net/ elsewhere\n"
	worker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, fixture)
	}))
	defer worker.Close()
	c := NewContent("", "", worker.URL, "")
	for _, path := range []string{"/portfolio", "/portfolio.gmi", "/portfolio/nus", "/portfolio/nus.gmi"} {
		code, _, body, handled := geminiMessageRoute(path, "", Visitor{Surface: "gemini"}, c)
		if !handled || code != 20 {
			t.Fatalf("%s should return the adapted portfolio", path)
		}
		if strings.Contains(body, "ssh://portfolio@ssh.cbassuarez.com/") {
			t.Errorf("%s leaked a TUI-only SSH action", path)
		}
		for _, label := range []string{"walk a scale", "mosh a clip", "run VPP", "browse the library"} {
			if !strings.Contains(body, "=> https://cbassuarez.com/access SSH instructions: "+label) {
				t.Errorf("%s needs an honest handoff for %q", path, label)
			}
		}
		for _, unchanged := range []string{"=> https://tenney.app the app", "=> /dm write to seb", "=> gemini://example.net/ elsewhere"} {
			if !strings.Contains(body, unchanged) {
				t.Errorf("%s altered an ordinary destination: %q", path, unchanged)
			}
		}
	}
	if raw := c.Portfolio("portfolio"); raw != fixture {
		t.Fatal("Gemini adaptation must not change the shared TUI document")
	}
}
