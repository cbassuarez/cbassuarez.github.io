package main

// Everything the portfolio TUI says on its own.
//
// What it says about the projects is NOT here. That lives in:
//   public/.well-known/portfolio.gmi       the home list and each entry
//   public/.well-known/portfolio-nus.gmi   the nus case study
//   public/papers/concerning-human-understanding.gmi   the paper, readable in the TUI
// Edit those and merge: the site deploys, and ssh, curl and Gemini pick the
// change up within five minutes. No server deploy needed.
//
// Links in those files decide what the TUI does with them:
//   an image URL (.png .jpg .gif) on cbassuarez.com   → drawn in the terminal
//   /string /board /board/post /dm /sign /room /feed  → the live piece, here
//   https://cbassuarez.com/... .gmi or /cli/...       → read here
//   https://github.com/cbassuarez/nus/releases        → downloads, per platform
//   a .pdf                                            → download command
//   anything else                                     → clickable link, y copies it
//
// The marks beside each entry are made from each project's own logo or wordmark by
// scripts/tui-marks.py (sources and their origins in scripts/marks/); run it
// after changing a source, and `--check` to confirm nothing drifted.
//
// Edit this file for the TUI's own words, then `fly deploy` in cli-server.

var tuiText = struct {
	Band        string // the coloured band at the top of every screen
	Greeting    string // above the intro on the home screen
	Ornament    string // drawn under the greeting, stretched to the width
	HomeKeys    string // {n} becomes the range of project numbers, like 1–8
	EntryKeys   string
	DocKeys     string
	ImageKeys   string
	InfoKeys    string
	RightNow    string
	OpenHere    string // footer when a link that opens inside the TUI is focused
	OpenWeb     string // footer when a web link is focused
	Copied      string
	WebTitle    string
	WebBody     string
	FileTitle   string
	FileBody    string
	Downloads   string
	VerifyHint  string
	NoImage     string
	Loading     string
	Sent        string
	Unreachable string
	Bye         string
}{
	Band:        " cbassuarez.com ",
	Greeting:    "hello, and welcome in.",
	Ornament:    "╾━━━━━●━━━━━━━━━━━━━━━━━━━●━━━━╼",
	HomeKeys:    "↑↓ choose · enter open · {n} jump · p pause · m write to me · q leave",
	EntryKeys:   "↑↓ links · enter open · {n} another project · esc back · q leave",
	DocKeys:     "↑↓ links and lines · space page · enter open · esc back · q leave",
	ImageKeys:   "esc back · q leave",
	InfoKeys:    "y copy · esc back · q leave",
	RightNow:    "right now",
	OpenHere:    "enter opens it here",
	OpenWeb:     "enter shows it · y copies it",
	Copied:      "copied to your clipboard (if your terminal allows it)",
	WebTitle:    "a link out",
	WebBody:     "This one lives on the web. Click it (cmd-click or ctrl-click in most terminals), or press y to copy it.",
	FileTitle:   "a file",
	FileBody:    "Download it from your own terminal with the command below. y copies it.",
	Downloads:   "nus · downloads",
	VerifyHint:  "to check a download against the release's checksums:",
	NoImage:     "this image couldn't be drawn here; the link opens it in a browser.",
	Loading:     "loading…",
	Sent:        "sent.",
	Unreachable: "that couldn't be reached right now.",
	Bye:         "thanks for stopping by. — seb",
}
