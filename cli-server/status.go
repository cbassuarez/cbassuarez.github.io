package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

const statusHelp = "usage: ssh ssh.cbassuarez.com status\n       ssh ssh.cbassuarez.com status set \"your public line\"\n       printf '%s' 'your public line' | ssh ssh.cbassuarez.com status set\n       ssh ssh.cbassuarez.com status clear\nwriting only opens for seb's SSH key.\n"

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
		return "no status line right now.\n"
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
		return "status line cleared.\n"
	}
	return "status line replaced:\n" + r.Status.Text + "\n"
}
