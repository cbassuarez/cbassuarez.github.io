package main

// Everything the portfolio TUI says on its own.
//
// What it says about the projects is NOT here. That lives in:
//   public/.well-known/portfolio.gmi       the contents and each project's menu
//   public/.well-known/portfolio-nus.gmi   the nus case study
//   public/papers/concerning-human-understanding.gmi   the paper, readable in the TUI
// Edit those and merge: the site deploys, and ssh, curl and Gemini pick the
// change up within five minutes. No server deploy needed.
//
// Each link in a project becomes a row of its menu. Text after " — " in a
// link's label is the row's description. What a row does depends on the link:
//   ssh://portfolio@ssh.cbassuarez.com/dmosh         → run dmosh here
//   ssh://portfolio@ssh.cbassuarez.com/tenney/scales → Tenney's scale library
//   ssh://portfolio@ssh.cbassuarez.com/vpp           → the VPP runtime
//   ssh://portfolio@ssh.cbassuarez.com/dex           → the Dex catalog
//   https://github.com/owner/repo                    → browse the source here
//   /string /board /board/post /dm /sign /room /feed → the live piece, here
//   https://cbassuarez.com/... .gmi, /chu, /cli/...  → read here
//   https://github.com/cbassuarez/nus/releases       → downloads, per platform
//   a .pdf                                           → the command that downloads it
//   anything else                                    → the link, clickable and copyable
//
// The marks beside each entry are made from each project's own logo or
// wordmark by scripts/tui-marks.py (sources and origins in scripts/marks/).
//
// Edit this file for the TUI's own words, then `fly deploy` in cli-server.

var tuiText = struct {
	Band     string // the coloured band at the top of every screen
	Greeting string
	Ornament string

	HomeKeys    string // {n} becomes the range of project numbers, like 1–8
	PageKeys    string // a project's own menu
	ListKeys    string // any other menu
	SettingKeys string // a menu row you change with ←→
	DocKeys     string
	ImageKeys   string
	InfoKeys    string
	LoadingKeys string

	// What each kind of row does, when its link doesn't say.
	SourceDetail    string
	WebDetail       string
	FileDetail      string
	DownloadsDetail string
	HereDetail      string

	RightNow        string
	BoardTitle      string
	LeaveLine       string
	LeaveLineDetail string
	WriteDM         string
	WritePost       string
	WriteSign       string
	NothingSent     string

	DmoshHead          string
	DmoshIntensity     string
	DmoshSecond        string
	DmoshRun           string
	DmoshMaking        string
	DmoshWaiting       string
	DmoshBusy          string
	DmoshDecoding      string
	DmoshFailed        string
	DmoshMissing       string
	DmoshTooSmall      string
	DmoshShowingMoshed string
	DmoshShowingSource string
	PlayKeys           string

	SourceTitle   string
	ReadmeDetail  string
	CommitsLabel  string
	CommitsDetail string
	FolderDetail  string
	TooBigHere    string
	TreeTruncated string
	RateLimited   string

	OpenHere      string // footer when a link that opens inside the TUI is focused
	OpenWeb       string // footer when a web link is focused
	Copied        string
	WebTitle      string
	WebBody       string
	FileTitle     string
	FileBody      string
	Downloads     string
	DownloadsHead string // %s is the release date
	VerifyHint    string
	NoImage       string
	Loading       string
	Unreachable   string
	Bye           string
}{
	Band:     " cbassuarez.com ",
	Greeting: "hello, and welcome in.",
	Ornament: "╾━━━━━●━━━━━━━━━━━━━━━━━━━●━━━━╼",

	HomeKeys:    "↑↓ choose · enter open · {n} jump · m write to me · q leave",
	PageKeys:    "↑↓ choose · enter open · esc back · {n} another project · q leave",
	ListKeys:    "↑↓ choose · enter open · esc back · q leave",
	SettingKeys: "←→ change · ↑↓ choose · esc back · q leave",
	DocKeys:     "↑↓ links and lines · space page · enter open · esc back · q leave",
	ImageKeys:   "esc back · q leave",
	InfoKeys:    "y copy · esc back · q leave",
	LoadingKeys: "esc cancels · q leave",

	SourceDetail:    "Browse the repository here: its README, recent commits, folders and files.",
	WebDetail:       "Lives on the web: enter shows the address, y copies it.",
	FileDetail:      "Enter gives the command that downloads it in your own terminal; y copies it.",
	DownloadsDetail: "Builds for macOS, Windows and Linux, each with the command to download it.",
	HereDetail:      "Reads here.",

	RightNow:        "right now",
	BoardTitle:      "the board",
	LeaveLine:       "leave a line",
	LeaveLineDetail: "One line. seb approves it first; then it fades, a word at a time, over ten days.",
	WriteDM:         "write to seb. only seb reads it.",
	WritePost:       "a line for the board. seb approves it first; then it fades over ten days.",
	WriteSign:       "one line for the guestbook.",
	NothingSent:     "nothing sent.",

	DmoshHead:          "dmosh's own engine runs here, on this server: the same Rust code as the desktop app. Pick a clip and an effect, then mosh it.",
	DmoshIntensity:     "How hard: for bloom, the extra copies of each frame; for stutter, how often it repeats.",
	DmoshSecond:        "Only for transition: the clip the first one melts into.",
	DmoshRun:           "Makes the clip with ffmpeg, moshes it with dmosh-core, then plays it here.",
	DmoshMaking:        "ffmpeg: making the ",
	DmoshWaiting:       "another visitor is moshing; yours is next.",
	DmoshBusy:          "dmosh is busy right now; try again in a minute.",
	DmoshDecoding:      "ffmpeg: decoding the result for your terminal",
	DmoshFailed:        "dmosh couldn't finish that one; try another effect or clip.",
	DmoshMissing:       "dmosh isn't installed on this server right now.",
	DmoshTooSmall:      "your terminal is too small to play the clip; make it bigger and try again.",
	DmoshShowingMoshed: "moshed",
	DmoshShowingSource: "the original",
	PlayKeys:           "space pause · o original/moshed · r again · esc back",

	SourceTitle:   "source",
	ReadmeDetail:  "The project's own introduction.",
	CommitsLabel:  "recent commits",
	CommitsDetail: "The last twenty, newest first.",
	FolderDetail:  "Open the folder.",
	TooBigHere:    "that file isn't text, or is too big to read here; its address is below.",
	TreeTruncated: "GitHub sent only part of this repository's file list; the rest is on the web.",
	RateLimited:   "GitHub has asked this server to slow down. Try again in a few minutes.",

	OpenHere:      "enter opens it here",
	OpenWeb:       "enter shows it · y copies it",
	Copied:        "copied to your clipboard (if your terminal allows it)",
	WebTitle:      "a link out",
	WebBody:       "This one lives on the web. Click it (cmd-click or ctrl-click in most terminals), or press y to copy it.",
	FileTitle:     "a file",
	FileBody:      "Download it from your own terminal with the command below. y copies it.",
	Downloads:     "nus · downloads",
	DownloadsHead: "Preview builds, released %s. Each row gives the command that downloads it.",
	VerifyHint:    "to check a download against the release's checksums:",
	NoImage:       "this image couldn't be drawn here; the link opens it in a browser.",
	Loading:       "loading…",
	Unreachable:   "that couldn't be reached right now.",
	Bye:           "thanks for stopping by. — seb",
}
