package main

import (
	"strings"
	"testing"
	"time"
)

func TestStringIdentityMatchesBrowserPalette(t *testing.T) {
	for i, want := range stringIdentityPalette {
		who := []string{"0000", "0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009"}[i]
		if got := stringIdentityRGB(who); got != want {
			t.Fatalf("%s: %v != %v", who, got, want)
		}
	}
	if stringIdentityRGB("ffff") != stringIdentityPalette[5] {
		t.Fatal("first-four-hex modulo differs from browser")
	}
	if stringIdentityRGB("0006more") != stringIdentityPalette[6] {
		t.Fatal("hash includes bytes beyond first four")
	}
	now := time.Now()
	st := &stringState{me: "0000", pos: .5, joined: true}
	st.addPluck(.2, now, true)
	st.note(stringEvent{Type: "pluck", Who: "0006", X: .8}, now)
	body := strings.Join(st.frame(80, 24, now, true), "\n")
	for _, want := range []string{stringIdentityInk("0000"), stringIdentityInk("0006"), "*", "o"} {
		if !strings.Contains(body, want) {
			t.Fatalf("missing identity presentation %q", want)
		}
	}
}
