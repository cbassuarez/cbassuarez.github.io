package main

import (
	"fmt"
	"io"
	"net/url"
	"strings"
)

const stringLobbyURL = "https://cbassuarez.com/labs/string/"

// A stock SSH connection has no local browser launch operation. The optional
// zero-install launcher explicitly enables this single-purpose stderr bridge.
// The launcher validates the exact sound origin before invoking the OS opener.
func browserOpenerCommand(args []string) bool {
	if len(args) < 2 || args[len(args)-1] != "--browser-opener" {
		return false
	}
	switch args[0] {
	case "continuonet":
		return true // may carry a bass before the flag
	case "portfolio", "tenney", "string", "letter":
		return len(args) == 2
	}
	return false
}

func writeBrowserOpenRequest(w io.Writer, address string) error {
	if len(address) > 512 || strings.ContainsAny(address, "\r\n\t") {
		return fmt.Errorf("invalid browser address")
	}
	u, err := url.Parse(address)
	if err != nil {
		return fmt.Errorf("invalid sound address")
	}
	if address == stringLobbyURL {
		_, err = fmt.Fprintf(w, "CBASSUAREZ_OPEN_URL\t%s\n", address)
		return err
	}
	if u.Host == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Path != "/tenney/" || u.RawQuery != "" {
		return fmt.Errorf("invalid sound address")
	}
	parts := strings.Split(u.Fragment, ".")
	if len(parts) != 2 || !(parts[0] == "local" || tenneyMachinePattern.MatchString(parts[0])) || !tenneyTokenPattern.MatchString(parts[1]) {
		return fmt.Errorf("invalid sound token")
	}
	_, err = fmt.Fprintf(w, "CBASSUAREZ_OPEN_URL\t%s\n", address)
	return err
}
