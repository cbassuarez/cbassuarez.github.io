package main

// The board, DMs to seb, replies and the inbox, as plain text for SSH and
// Gemini. Every write goes through the signed relay (relay.go); the worker
// stores only hashed sender tags and redacts stored text over ten days.

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

type apiError struct {
	Error  string `json:"error"`
	Reason string `json:"reason"`
}

// friendlyError turns a worker error into one line a visitor can act on.
func friendlyError(status int, e apiError) string {
	switch e.Error {
	case "status_not_allowed":
		return "only seb's SSH key can change the status line."
	case "status_required":
		return "write a status line first; use status clear to remove it."
	case "status_too_long":
		return "the status line can be up to 500 characters."
	case "status_unconfigured", "status_unavailable":
		return "the status line isn't available right now."
	case "not_allowed_on_board":
		switch e.Reason {
		case "link":
			return "the board doesn't take links."
		case "email", "phone", "address", "id_number":
			return "the board doesn't take contact details or addresses. send those as a dm instead."
		case "too_short":
			return "that's too short to post."
		}
		return "that can't go on the board."
	case "message_required", "reply_required":
		return "nothing to send: write something first."
	case "rate_limited", "daily_limit":
		return "that's enough for now. try again later."
	case "board_queue_full", "inbox_full_today":
		return "the queue is full today. try again tomorrow."
	case "identity_required":
		return "this needs your ssh key or a gemini client certificate."
	case "not_yours":
		return "that message isn't yours to delete."
	case "no_such_message", "not_pending":
		return "no such message."
	case "not_allowed":
		return "the inbox only opens for seb's key."
	case "sender_cannot_receive_replies":
		return "that sender left no key, so a reply can't reach them."
	case "messages_unconfigured", "relay_unconfigured", "not_found":
		return "messages aren't switched on yet."
	}
	if status >= 500 {
		return "the site couldn't take that right now. try again in a minute."
	}
	return fmt.Sprintf("that didn't work (%s).", e.Error)
}

// call does a relayed request and decodes JSON into out. On failure it
// returns a visitor-facing line.
func (c *Content) call(method, path string, payload any, v Visitor, out any) (bool, string) {
	var body []byte
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return false, "that didn't work."
		}
		body = b
	}
	resp, err := c.relayDo(method, path, body, v)
	if err != nil {
		if strings.Contains(err.Error(), "relay secret") {
			return false, "messages aren't switched on yet."
		}
		return false, "the site is unreachable right now."
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if resp.StatusCode != http.StatusOK {
		var e apiError
		_ = json.Unmarshal(raw, &e)
		return false, friendlyError(resp.StatusCode, e)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			return false, "the site returned something unexpected."
		}
	}
	return true, ""
}

func indent(text, prefix string) string {
	lines := strings.Split(strings.TrimRight(text, "\n"), "\n")
	for i, l := range lines {
		lines[i] = prefix + l
	}
	return strings.Join(lines, "\n")
}

func day(iso string) string {
	if len(iso) >= 10 {
		return iso[:10]
	}
	return iso
}

// ── public ───────────────────────────────────────────────────────────────

type boardResponse struct {
	Posts []struct {
		ID       string `json:"id"`
		Text     string `json:"text"`
		At       string `json:"at"`
		Source   string `json:"source"`
		Redacted int    `json:"redacted"`
		Words    int    `json:"words"`
	} `json:"posts"`
}

func (c *Content) RenderBoard() string {
	return c.renderBoard("\nleave a line:  ssh ssh.cbassuarez.com post   (seb approves it first)\n")
}

func (c *Content) renderBoard(action string) string {
	resp, err := c.httpGet(c.WorkerURL + "/api/board")
	if err != nil {
		return "the board is unreachable right now.\n"
	}
	defer resp.Body.Close()
	var board boardResponse
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 512*1024)).Decode(&board) != nil {
		return "the board isn't open yet.\n"
	}
	var b strings.Builder
	b.WriteString("the board: lines people left, fading word by word over ten days.\n\n")
	if len(board.Posts) == 0 {
		b.WriteString("  nothing here right now.\n")
	}
	for _, p := range board.Posts {
		fmt.Fprintf(&b, "  %s  %s\n\n", day(p.At), strings.ReplaceAll(strings.TrimSpace(p.Text), "\n", "\n              "))
	}
	b.WriteString(action)
	return b.String()
}

type postResponse struct {
	ID              string `json:"id"`
	RepliesPossible bool   `json:"repliesPossible"`
	Deletable       bool   `json:"deletable"`
}

func (c *Content) PostBoard(v Visitor, text string) string {
	var r postResponse
	if ok, msg := c.call("POST", "/api/board", map[string]string{"text": text}, v, &r); !ok {
		return msg + "\n"
	}
	out := "held for seb to approve. once it's up, it fades over ten days.\n"
	if r.Deletable {
		if v.Surface == "gemini" {
			out += fmt.Sprintf("=> /delete/board/%s take it back with this certificate\n", r.ID)
		} else {
			out += fmt.Sprintf("take it back any time:  ssh ssh.cbassuarez.com delete board %s\n", r.ID)
		}
	}
	return out
}

func (c *Content) SendDM(v Visitor, text string) string {
	var r postResponse
	if ok, msg := c.call("POST", "/api/dm", map[string]string{"text": text}, v, &r); !ok {
		return msg + "\n"
	}
	out := "sent. only seb reads it, and it fades over ten days once read.\n"
	if r.RepliesPossible {
		if v.Surface == "gemini" {
			out += "if seb replies, it will be at gemini://gemini.cbassuarez.com/mail, with this certificate.\n"
		} else {
			out += "check for a reply with the same key:  ssh ssh.cbassuarez.com mail\n"
		}
	} else {
		out += "you came without a " + replyIdentity(v) + ", so a reply can't find you. put an address in the message if you want an answer.\n"
	}
	return out
}

type mailResponse struct {
	Messages []struct {
		ID     string `json:"id"`
		SentAt string `json:"sentAt"`
		Text   string `json:"text"`
		Reply  *struct {
			Text string `json:"text"`
			At   string `json:"at"`
		} `json:"reply"`
	} `json:"messages"`
}

func (c *Content) RenderMail(v Visitor) string {
	identity := replyIdentity(v)
	if !v.CanReceiveReplies() {
		return "replies are tied to the " + identity + " you wrote with. connect with that " + identity + " to see them.\n"
	}
	var r mailResponse
	if ok, msg := c.call("POST", "/api/mail", map[string]string{}, v, &r); !ok {
		return msg + "\n"
	}
	if len(r.Messages) == 0 {
		return "nothing here for this " + identity + ".\n"
	}
	var b strings.Builder
	for _, m := range r.Messages {
		fmt.Fprintf(&b, "you, %s:\n%s\n", day(m.SentAt), indent(m.Text, "  "))
		if m.Reply != nil {
			fmt.Fprintf(&b, "seb, %s:\n%s\n", day(m.Reply.At), indent(m.Reply.Text, "  "))
		} else {
			b.WriteString("  (no reply yet)\n")
		}
		b.WriteString("\n")
	}
	b.WriteString("replies fade over ten days from when you first see them.\n")
	return b.String()
}

func replyIdentity(v Visitor) string {
	if v.Surface == "gemini" {
		return "client certificate"
	}
	return "key"
}

// Tell a visitor how a reply can find them before they write, while they can
// still choose another way to reach seb or include a return address.
func dmPrompt(v Visitor) string {
	prompt := "write to seb. only seb reads it.\n"
	identity := replyIdentity(v)
	if v.CanReceiveReplies() {
		return prompt + "if seb replies, come back to mail with this same " + identity + "."
	}
	return prompt + "no " + identity + ", so a reply can't find you here. include an email address if you want an answer."
}

func (c *Content) DeleteMessage(v Visitor, kind, id string) string {
	if kind != "board" && kind != "dm" {
		return "usage: ssh ssh.cbassuarez.com delete board <id>   (or: delete dm <id>)\n"
	}
	if ok, msg := c.call("POST", "/api/messages/delete", map[string]string{"kind": kind, "id": id}, v, nil); !ok {
		return msg + "\n"
	}
	return "gone.\n"
}

func (c *Content) SignGuestbook(v Visitor, name, message string) string {
	if !v.CanReceiveReplies() {
		return "signing needs a key (or a gemini client certificate), so each one signs once.\n"
	}
	if strings.TrimSpace(message) == "" {
		return "nothing to sign with: write a line first.\n"
	}
	if strings.TrimSpace(name) == "" {
		name = "anonymous"
	}
	resp, err := c.relayDo("POST", "/api/guestbook", mustJSON(map[string]string{"name": name, "message": message}), v)
	if err != nil {
		return "the guestbook is unreachable right now.\n"
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case 200:
		return "signed. it's at https://cbassuarez.com/labs/guestbook\n"
	case 409:
		return "this key has already signed.\n"
	case 429:
		return "that's enough for now. try again later.\n"
	default:
		return "the guestbook couldn't take that right now.\n"
	}
}

func mustJSON(v any) []byte {
	b, _ := json.Marshal(v)
	return b
}

// ── seb's inbox (allowlisted key only; the worker enforces it) ───────────

type inboxResponse struct {
	Pending []struct {
		ID     string `json:"id"`
		Text   string `json:"text"`
		At     string `json:"at"`
		Source string `json:"source"`
	} `json:"pending"`
	DMs []struct {
		ID       string `json:"id"`
		Text     string `json:"text"`
		At       string `json:"at"`
		Source   string `json:"source"`
		Unread   bool   `json:"unread"`
		CanReply bool   `json:"canReply"`
		Reply    *struct {
			Text string `json:"text"`
			Seen bool   `json:"seen"`
		} `json:"reply"`
	} `json:"dms"`
}

func (c *Content) RenderInbox(v Visitor) string {
	var r inboxResponse
	if ok, msg := c.call("POST", "/api/inbox", map[string]string{}, v, &r); !ok {
		return msg + "\n"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "waiting for approval (%d)\n\n", len(r.Pending))
	for _, p := range r.Pending {
		fmt.Fprintf(&b, "  [%s] %s · %s\n%s\n", p.ID, day(p.At), p.Source, indent(p.Text, "    "))
		fmt.Fprintf(&b, "    approve: ssh ssh.cbassuarez.com inbox approve %s\n    reject:  ssh ssh.cbassuarez.com inbox reject %s\n\n", p.ID, p.ID)
	}
	unread := 0
	for _, d := range r.DMs {
		if d.Unread {
			unread++
		}
	}
	fmt.Fprintf(&b, "messages (%d, %d new)\n\n", len(r.DMs), unread)
	for _, d := range r.DMs {
		flag := ""
		if d.Unread {
			flag = " · new"
		}
		fmt.Fprintf(&b, "  [%s] %s · %s%s\n%s\n", d.ID, day(d.At), d.Source, flag, indent(d.Text, "    "))
		switch {
		case d.Reply != nil && d.Reply.Seen:
			b.WriteString("    you replied; they've seen it.\n")
		case d.Reply != nil:
			b.WriteString("    you replied; not seen yet.\n")
		case d.CanReply:
			fmt.Fprintf(&b, "    reply: ssh ssh.cbassuarez.com inbox reply %s < reply.txt\n", d.ID)
		default:
			b.WriteString("    (no key: can't be answered here)\n")
		}
		b.WriteString("\n")
	}
	b.WriteString("messages fade over ten days from when you open them; reply before then.\n")
	return b.String()
}

func (c *Content) InboxAction(v Visitor, action, id, text string) string {
	if id == "" {
		return "usage: ssh ssh.cbassuarez.com inbox approve|reject <id>   or   inbox reply <id> < reply.txt\n"
	}
	payload := map[string]string{"id": id}
	switch action {
	case "approve", "reject":
	case "reply":
		if strings.TrimSpace(text) == "" {
			return "nothing to send: pipe the reply in, or type it and press ctrl-d.\n"
		}
		payload["text"] = text
	default:
		return "inbox commands: approve <id>, reject <id>, reply <id>\n"
	}
	if ok, msg := c.call("POST", "/api/inbox/"+action, payload, v, nil); !ok {
		return msg + "\n"
	}
	switch action {
	case "approve":
		return "approved. it's on the board, and starts to fade now.\n"
	case "reject":
		return "rejected and deleted.\n"
	}
	return "replied. they'll see it next time they check their replies.\n"
}
