package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestBrowserOpenerRequiresExplicitLauncherCapability(t *testing.T) {
	for _, args := range [][]string{nil, {"tenney"}, {"portfolio"}, {"dm", "--browser-opener"}, {"tenney", "--browser-opener", "unexpected"}} {
		if browserOpenerCommand(args) {
			t.Fatalf("browser capability unexpectedly enabled for %v", args)
		}
	}
	for _, command := range []string{"tenney", "string", "portfolio", "letter"} {
		if !browserOpenerCommand([]string{command, "--browser-opener"}) {
			t.Fatal("launcher capability was not recognized")
		}
	}
}

func TestStringBrowserRequestOpensOnlyTheSharedLobby(t *testing.T) {
	var stderr bytes.Buffer
	if err := writeBrowserOpenRequest(&stderr, stringLobbyURL); err != nil {
		t.Fatal(err)
	}
	if stderr.String() != "CBASSUAREZ_OPEN_URL\t"+stringLobbyURL+"\n" {
		t.Fatal("String must open the existing shared lobby")
	}
	for _, address := range []string{"https://cbassuarez.com.evil.example/labs/string/", "http://cbassuarez.com/labs/string/", stringLobbyURL + "?redirect=evil", stringLobbyURL + "#token", "https://user@cbassuarez.com/labs/string/", stringLobbyURL + "../tenney/"} {
		stderr.Reset()
		if err := writeBrowserOpenRequest(&stderr, address); err == nil || stderr.Len() != 0 {
			t.Fatalf("invalid lobby request accepted: %q", address)
		}
	}
}

func TestBrowserOpenRequestIsOneBoundedSoundURL(t *testing.T) {
	address := "https://cbassuarez-cli.fly.dev/tenney/#080079df09dd38." + strings.Repeat("a", 64)
	var stderr bytes.Buffer
	if err := writeBrowserOpenRequest(&stderr, address); err != nil {
		t.Fatal(err)
	}
	if stderr.String() != "CBASSUAREZ_OPEN_URL\t"+address+"\n" {
		t.Fatal("browser request must be a single framed stderr event")
	}
	for _, invalid := range []string{"file:///etc/passwd", "https://example.com/", address + "\nCBASSUAREZ_OPEN_URL\thttps://evil.example", address + "\tbad", address + "?bad", strings.Repeat("a", 513)} {
		stderr.Reset()
		if err := writeBrowserOpenRequest(&stderr, invalid); err == nil || stderr.Len() != 0 {
			t.Fatalf("invalid event was accepted: %q", invalid)
		}
	}
}

func TestTenneyConfigureRequestsLocalBrowserOnlyOnSelection(t *testing.T) {
	hub := newTenneySoundHub("https://cbassuarez-cli.fly.dev", "080079df09dd38")
	defer hub.Close()
	p, c := loadPortfolio(t)
	m := newTUIModel(p, c, 100, 36)
	m.c = &Content{tenneySound: hub}
	m.browserOpener = true
	m.openProject(sectionIndex(m, "Tenney"))
	if m.tenneyRoom != nil || m.intent != nil {
		t.Fatal("entering the Tenney object must not launch or pair a browser")
	}
	openTenneyDemo(m)
	demo := m.top()
	if m.tenneyRoom != nil || m.intent != nil {
		t.Fatal("entering the instrument must not launch a browser")
	}
	m.handle("s")
	if m.top() != demo || m.intent == nil || m.intent.kind != "open-browser" || m.intent.text != m.tenneyRoom.URL() {
		t.Fatal("Configure must request the local browser directly and keep the instrument open")
	}
	room := m.tenneyRoom
	m.intent = nil
	m.handle("s")
	if m.tenneyRoom != room || m.intent == nil || m.intent.kind != "open-browser" {
		t.Fatal("explicit reconfiguration must reuse the current sound visit")
	}
}
