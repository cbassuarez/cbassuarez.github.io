package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

const statusHelp = `Site status: one public line on https://cbassuarez.com/
Each post replaces the previous line below the Oblique Strategies quote.

Read the current line:
  ssh ssh.cbassuarez.com status

Post a line directly:
  ssh ssh.cbassuarez.com status set "your public line"

Or write interactively:
  ssh -t ssh.cbassuarez.com status set
  Type your message, then press Ctrl-D to publish. Ctrl-C cancels.

Or pipe literal text:
  printf '%s' 'your public line' | ssh ssh.cbassuarez.com status set

Remove the current line:
  ssh ssh.cbassuarez.com status clear

Only Seb's allowlisted SSH key can post or clear. Use the same key as
the owner inbox. If SSH offers a different key, select the owner key:
  ssh -i /path/to/owner-key -o IdentitiesOnly=yes ssh.cbassuarez.com status set

The limit is 500 characters. Newlines become spaces. Blank or cancelled
input leaves the current line unchanged. There is no public history.

Posting updates live storage. No build, commit or deployment is needed.
Allow about a minute for storage propagation. Open pages also check once
per minute; reload the homepage after waiting if the old line remains.
Read back with: ssh ssh.cbassuarez.com status
Web instructions: https://cbassuarez.com/access#status
`

const statusReceipt = "\nNo deployment is needed. See https://cbassuarez.com/\nAllow about a minute for storage propagation; open pages check once per minute.\nRead back: ssh ssh.cbassuarez.com status\n"

// OpenSSH has already removed the caller's local shell quoting. Treat the
// message as literal text so an apostrophe cannot turn a status into an
// unparseable remote shell command. This service never executes a shell.
func parseStatusCommand(raw string) (action, text string, isStatus bool) {
	split := func(s string) (string, string) {
		s = strings.TrimSpace(s)
		at := strings.IndexAny(s, " \t\r\n")
		if at < 0 {
			return s, ""
		}
		return s[:at], strings.TrimSpace(s[at:])
	}
	command, rest := split(raw)
	if !strings.EqualFold(command, "status") {
		return "", "", false
	}
	action, text = split(rest)
	return strings.ToLower(action), text, true
}

type statusResponse struct {
	Status *struct {
		Text string `json:"text"`
		At   string `json:"at"`
	} `json:"status"`
}

func (c *Content) RenderStatus() string {
	resp, err := c.httpGet(c.WorkerURL + "/api/status")
	if err != nil {
		return "the status line is unreachable right now.\n"
	}
	defer resp.Body.Close()
	var r statusResponse
	if resp.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(resp.Body, 16*1024)).Decode(&r) != nil {
		return "the status line isn't available right now.\n"
	}
	if r.Status == nil {
		return "no status line right now.\nTo post one: ssh ssh.cbassuarez.com status help\n"
	}
	return r.Status.Text + "\n"
}

// The worker makes the allowlist decision after verifying the signed relay.
// Keep the local surface guard as well so no Gemini route can write a status.
func (c *Content) SetStatus(v Visitor, text string, clear bool) string {
	if v.Surface != "ssh" || v.Credential == "" {
		return "only seb's SSH key can change the status line.\n"
	}
	var payload any = map[string]string{"text": text}
	if clear {
		payload = map[string]bool{"clear": true}
	} else if strings.TrimSpace(text) == "" {
		return "nothing to post; the current status line is unchanged.\n"
	}
	var r statusResponse
	if ok, msg := c.call("POST", "/api/status", payload, v, &r); !ok {
		return msg + "\n"
	}
	if r.Status == nil {
		return "status line cleared.\n" + statusReceipt
	}
	return "status line replaced:\n" + r.Status.Text + "\n" + statusReceipt
}
