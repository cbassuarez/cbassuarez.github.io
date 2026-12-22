# cli-server

The SSH and Gemini front-end for cbassuarez.com. A default terminal visit opens
an interactive welcome; without a PTY, it prints the plain-text edition and
closes. The portfolio and String also take an interactive terminal. Gemini
offers linked reading, messages and handoffs into browser/SSH pieces. Public
reading needs no account; owner actions require an allowlisted SSH public key.
Both surfaces share a content layer that fetches state from the Cloudflare worker.

```
ssh ssh.cbassuarez.com              # interactive welcome; q leaves
ssh -T ssh.cbassuarez.com           # plain-text greeting, then close
ssh portfolio@ssh.cbassuarez.com    # interactive portfolio; q leaves
ssh blog@ssh.cbassuarez.com         # interactive blog
ssh -T blog@ssh.cbassuarez.com      # plain index with commands
ssh blog@ssh.cbassuarez.com continue | less
ssh blog@ssh.cbassuarez.com zeroth-order | less
ssh -t ssh.cbassuarez.com string    # play String; q leaves
ssh -t ssh.cbassuarez.com tenney    # small Tenney instrument; browser sound tab
ssh -t ssh.cbassuarez.com continuonet    # a neural network that realizes figured bass
ssh ssh.cbassuarez.com continuonet C3 G2 A2:6 F2 | mpv -    # the same, as a WAV
ssh ssh.cbassuarez.com feed         # what's been happening online today
ssh ssh.cbassuarez.com room         # /404 anteroom state
ssh ssh.cbassuarez.com works        # list of works
ssh ssh.cbassuarez.com contact      # how to reach
ssh ssh.cbassuarez.com version      # build label
ssh ssh.cbassuarez.com status       # seb's latest public line

gemini://gemini.cbassuarez.com/     # linked reading (with => links)
gemini://gemini.cbassuarez.com/constructions # the work, with photo/source links
```

## Tenney: terminal controls, browser sound

For **configure sound** to open the default browser directly, start the
portfolio with its zero-install launcher:

```sh
curl -fsSL https://cbassuarez.com/ssh-portfolio | bash
```

Choose Tenney, then **configure sound**. The browser opens immediately; enable
sound there once and return to the terminal. Opening Tenney itself has no
browser action. To start directly in the instrument, use
`curl -fsSL https://cbassuarez.com/ssh-portfolio | bash -s -- tenney`.

The launcher uses system SSH and the OS default-browser opener (`open` on
macOS, `xdg-open` on Linux desktops). It installs nothing and changes no SSH
settings. Only an explicit Configure action sends a request on SSH's separate
stderr stream. The launcher accepts only this service's HTTPS sound URL or the
exact shared String lobby URL, and
passes it as one quoted argument to the opener; it never evaluates commands
from the server. Terminal input, rendering and resizing still use system SSH.

Ordinary `ssh portfolio@ssh.cbassuarez.com` remains supported for terminal
reading and tools. Direct browser opening needs the launcher above. Configure
never opens another terminal menu; it leaves the current Tenney screen in place.

Arrows walk the octave-folded 3·5 lattice and play the selected ratio. Space
repeats it; `c` plays the root and selected note together; `e` pairs the pure
pitch with the nearest equal-tempered pitch so their beating is audible. Try
Up from the root for 5/4, then `e`. `+`/`-` change register, `r` resets, and
Escape returns. `s` (or `l`) configures sound. The existing scale library remains available.

The math and folded-sine tone engine are adapted from Tenney's native Swift
source, with provenance and Apache license in [`tenney/SOURCES.md`](tenney/SOURCES.md).
The server renders bounded, enveloped WAV notes. Sound travels over a separate
HTTPS/WebSocket connection to the same Fly machine as the SSH visit; it is not
an SSH audio extension. The browser cannot issue terminal commands. Links are
unguessable, temporary, limited to two sound tabs, and invalidated when the SSH
visit ends (or after 30 minutes). Muting/closing the sound tab disconnects it.
New notes replace old ones rather than accumulating a queue.

## ContinuoNet: the page's player, on this server

The reading of a bass comes from the page's own modules, bundled into
`continuonet/core.js` by `scripts/build-continuonet.sh` and run in goja. The
playing comes from the page's own `player.zip`, run by `continuonet/perform.py`
with NumPy, which also mixes the page's recorded keys into one channel. The
Dockerfile takes both from the published commit in `CONTINUONET_COMMIT`; after
changing the page, push it, rebuild `core.js`, move that commit and deploy.

A performance is a separate process that is stopped when its visitor leaves.
One runs at a time, and never beside a mosh. In the terminal it lasts at most
42 seconds and sounds in the same tab as Tenney; through a pipe, 60 seconds.

To test the player itself, lay it out and point the tests at it:

```sh
python continuonet/prepare.py ../public/labs/continuonet /tmp/continuonet
CONTINUONET_HOME=/tmp/continuonet CONTINUONET_PYTHON=python go test .
```

## String: one shared lobby

Start the same launcher with `bash -s -- string` to go directly to String.
On its native String screen, **Enter** or **s** chooses Configure sound and
opens `https://cbassuarez.com/labs/string/` in the default browser. It keeps the
current SSH visit open and creates no separate sound page. Entering String
itself does not open a tab.

Use the existing **Play String** action (or tap the instrument) to enable browser
audio, then return to the terminal: Space plucks and the arrows change position.
An audio-enabled lobby stays connected when its tab is hidden; leaving or
closing the page disconnects it.
SSH plucks, browser plucks and their audio all use the same room and existing
String engine. Each SSH visit has a fresh string identity; the Worker tags
verified SSH events with `source: "ssh"` for source-specific rendering.

The existing Fly app also serves the sound tab on HTTPS port 443 through its
internal HTTP port 8080. `TENNEY_PUBLIC_URL` is the public HTTPS origin;
`TENNEY_HTTP_ADDR` is the listen address. Local defaults are
`http://127.0.0.1:8080` and `127.0.0.1:8080`; set both when using another port.
`TENNEY_HTTP_ENABLED=false` disables the companion. HTTP health is `/healthz`.
The URL carries the originating Fly machine ID so the proxy can replay a
WebSocket handshake to that machine before upgrading; no shared state store is
needed. A deployment/restart ends temporary visits and requires a new link.

## Reading the blog

Start with the same command on Windows, Linux and macOS in an interactive
terminal with SSH.

```sh
ssh ssh.cbassuarez.com
```

Press **B** on the welcome letter or select **blog** from the Ctrl-B menu.
Use the arrows and Enter or type a post number. Space pages forward, lowercase
b pages back, n jumps to the notes and Escape returns to your place. Press w
for the web address or q to leave. Escape from the index returns to the letter.
Direct visits with `ssh blog@ssh.cbassuarez.com` still open at the index.

Continue shows the original inline prints in terminals that answer the
Kitty graphics query. Others use true-color half blocks. Press i to enlarge
the nearest print, ← or → to change prints and Escape to return to the essay.
The Ledger image uses its still frame. The plain text edition keeps the
image descriptions.

### Jean Rondeau and the Bowery

Press **p** in Continue. Ctrl-click **Open the sound walk** (Command-click
on Mac) or scan the code with your phone. The code appears when it fits,
including at 80×24. The y key copies the link in terminals that permit
clipboard access. Keep the link private. It pairs one player to your visit.

Choose **Listen** and keep the player visible. The terminal automatically
returns to your place when playback starts. Press p again to pause or resume
and [ or ] to skip 15 seconds. Leaving the essay ends the pairing and pauses
playback. The link expires when the SSH visit ends or after 30 minutes.

The browser plays both official YouTube embeds and the synchronized stereo
or six-channel field recording over HTTPS. The terminal exchanges playback
controls and elapsed time with that player. Plain SSH cannot start an app on
the reader's machine. This route needs no launcher or second command.

#### Optional Mac window

For a single visit on a Mac, use the system shell and WebKit. This runs
the site's launcher locally with your user account, so use it only if you
trust the host. You can [inspect the source](ssh-blog-mac.sh) first.

```sh
ssh blog@ssh.cbassuarez.com mac | sh
```

Open Continue and press p. A small WebKit window plays the official YouTube
embeds and the synchronized street mix. Keep it visible. The essay stays in
the terminal. Press p again to pause or resume and [ or ] to skip 15 seconds.
Leaving the essay closes the player. Close the window and press p to start over.

The first connection delivers the script. The launcher opens the interactive
connection with the blog account's `--player` command in the same terminal. It
accepts only a session key and a close signal over SSH stderr. It builds the
player URL locally on cbassuarez.com. The media come directly over HTTPS.
The Mac needs internet access, and playback depends on YouTube allowing each
embed. The launcher needs no developer tools and leaves your SSH configuration
alone. If you already have the [Swift launcher](https://cbassuarez.com/ssh-blog),
you can keep using `ssh-blog`.

#### Street sound only

For the 16:32 stereo street recording alone, pipe the SSH stream into a
local player. The server refuses to send audio to an interactive terminal.

```sh
ssh -T blog@ssh.cbassuarez.com walk | ffplay -nodisp -autoexit -loglevel error -
```

`public/blog/continue/bowery.mp3` is the field-only headphone mix with the
web player's filter and level changes. Update this file when the mix changes.
It contains neither YouTube performance.

The SSH reader follows the public links in `/blog/`. Add posts to the
site’s index using the existing paragraph, link and small description format,
and keep the piece in an `article` with a heading. Only listed paths under
`/blog/` are eligible. The index and each article refresh on demand after
five minutes. A failed refresh keeps the last good copy and retries after
30 seconds. Published copy edits require no SSH deployment.

## Owner status line

The website reads the latest line directly from the Worker. **Posting a
message does not require a build, commit, push or deployment.** Each new post
replaces the previous line below the Oblique Strategies quote on the homepage.
The SSH/Gemini connection instructions appear beneath it.

Start with the instructions in the SSH service itself:

```sh
ssh ssh.cbassuarez.com status help
```

Read, post or clear the line:

```sh
ssh ssh.cbassuarez.com status
ssh ssh.cbassuarez.com status set "working on something new today."
printf '%s' 'a thought to keep for a while.' | ssh ssh.cbassuarez.com status set
ssh -t ssh.cbassuarez.com status set
ssh ssh.cbassuarez.com status clear
```

The interactive command accepts a message, then Ctrl-D publishes it; Ctrl-C
cancels. Without `-t`, `status set` reads stdin to EOF, so it also accepts a
piped file. Blank or cancelled input leaves the previous line alone. The
limit is 500 characters. Newlines and extra whitespace become spaces;
overlong text is rejected rather than truncated. There is one stored line,
with no public history or automatic expiry.

Only a verified SSH key listed in the Worker's `MESSAGES_ADMIN_CREDENTIALS`
can post or clear the line. Use the same key as the owner inbox. If your SSH
agent offers another key first, select the intended key explicitly:

```sh
ssh -i /path/to/owner-key -o IdentitiesOnly=yes ssh.cbassuarez.com status set
```

A successful write prints the saved line, homepage URL, readback command and
propagation timing. KV updates can take about a minute to reach every
location. Open website tabs poll once per minute as well; allow for both
storage propagation and the next poll, or reload the homepage after waiting.
`ssh ssh.cbassuarez.com status` reads the current stored line. The native web
guide is at `https://cbassuarez.com/access#status`.

### One-time setup and code releases

The status feature requires the website, Go SSH service and Worker route to
be deployed once. GitHub Pages publishes the website. Deploy the Worker from
the repository root with `wrangler deploy --config workers/seb-feed/wrangler.toml`
and deploy the SSH service with `fly deploy` from `cli-server/`. The Pages
workflow does not deploy those services. Repeat these deployments only when
the corresponding code changes, not when posting a new status.

Fly's `RELAY_SECRET` must match the Worker's `RELAY_SECRET`. The Worker
allowlist contains the hash printed by `ssh ssh.cbassuarez.com whoami`, using
the same key that will post. Configure these existing settings once; a normal
post does not change credentials or configuration. Do not put private SSH
keys or relay secrets in this repository.

Anyone can read the line over SSH or `gemini://gemini.cbassuarez.com/status`.
Gemini cannot change it. The portfolio TUI is a public visitor interface;
owner posting uses the explicit `status set` SSH command above.

## Layout

| File | Role |
|---|---|
| `main.go`    | boots SSH + Gemini servers from env config |
| `content.go` | letter loader + per-page renderers (calls the worker) |
| `ssh.go`     | one-shot SSH session handler (gliderlabs/ssh) |
| `gemini.go`  | Gemini protocol over TLS |
| `Dockerfile` | multi-stage Go build → small alpine image |
| `fly.toml`   | Fly.io app config (TCP services on :22 and :1965) |

The canonical letter lives at `https://cbassuarez.com/.well-known/cli-letter.txt`
(in the main repo's `public/.well-known/`). The binary fetches it on demand,
caches for 5 min, and falls back to a hard-coded copy if the site is down.
Keep the standalone `from here:` line: Gemini takes the shared greeting before
it and supplies native links instead of the SSH command menu. Update
`FallbackLetter` in `content.go` alongside the canonical file; a test checks
that they agree. The Worker's `CLI_LETTER_FALLBACK` must agree too. The shared
prose is `letterOpening`; `letter_content.go` holds the documentary plate URL
and the CONSTRUCTIONS reading with an exact excerpt from the source paper.
Gemini also adapts the portfolio's TUI-internal SSH action links into web
connection instructions; the shared Gemtext and SSH tools remain unchanged.

Reading needs no identity. An SSH public key or Gemini client certificate
lets replies find the visitor again; the same credential must be presented
on return. These are separate identities across protocols. A Gemini board
post can be retracted with its original certificate through a native link;
the deletion page asks for explicit confirmation before it acts.

The TUI keeps writing results in a scrollable document, including reply and
retry instructions. Escape returns to the visit; q leaves. A cancelled or
empty direct SSH message is not submitted.

## Receiving and responding

The private-message route reaches the existing signed Worker relay. Reading
the public welcome requires no key. A visitor who wants a reply here must write
with an SSH public key or Gemini client certificate and return with the same
credential; those two protocols have separate return identities. Keyless
visitors can include an email address. The system does not promise a reply.

Seb reads the inbox with an SSH key allowlisted in
`MESSAGES_ADMIN_CREDENTIALS`:

```sh
ssh -i /path/to/owner-key -o IdentitiesOnly=yes ssh.cbassuarez.com inbox
ssh -i /path/to/owner-key -o IdentitiesOnly=yes ssh.cbassuarez.com inbox reply MESSAGE_ID < reply.txt
```

The first command opens the displayed messages and starts their ten-day fade;
the inbox shows whether a sender can receive a reply and whether an existing
reply has been seen. The visitor reads an SSH reply with `ssh
ssh.cbassuarez.com mail`, using the original key, or opens `/mail` in Gemini
with the original certificate. Replies begin their own ten-day fade when the
visitor first sees them. Board approval/rejection remains separate.

The Worker has an inbox-digest delivery path through the configured contact
form service. Configuration and a local relay test do not prove that Seb
received a digest, saw a message, or replied. Validate those steps with an
explicitly labelled test message and Seb's real routine before claiming a
complete production correspondence loop.

## Local dev

```sh
# Generate an ephemeral host key
ssh-keygen -t ed25519 -f /tmp/ssh_host_ed25519 -N ""

# Generate a self-signed cert for Gemini
openssl req -x509 -newkey ed25519 -nodes -days 365 \
  -subj "/CN=localhost" \
  -keyout /tmp/gemini.key -out /tmp/gemini.crt

# Run
SSH_HOST_KEY_PATHS=/tmp/ssh_host_ed25519 \
GEMINI_CERT_PATH=/tmp/gemini.crt \
GEMINI_KEY_PATH=/tmp/gemini.key \
GEMINI_ENABLED=true \
SSH_ADDR=:2222 GEMINI_ADDR=:1965 \
go run .
```

Verify:

```sh
ssh -p 2222 anyone@localhost                # welcome
ssh -p 2222 anyone@localhost feed           # feed prose

# Gemini (use a Gemini browser like amfora, lagrange, or `gmni`)
gmni gemini://localhost/feed
```

## Deploy to Fly.io

```sh
# One-time
fly auth signup
fly launch --no-deploy           # creates the app, picks region

# Generate persistent secrets
ssh-keygen -t ed25519 -f /tmp/ssh_host_ed25519 -N ""
openssl req -x509 -newkey ed25519 -nodes -days 3650 \
  -subj "/CN=gemini.cbassuarez.com" \
  -keyout /tmp/gemini.key -out /tmp/gemini.crt

fly secrets set \
  SSH_HOST_KEY="$(cat /tmp/ssh_host_ed25519)" \
  GEMINI_CERT="$(cat /tmp/gemini.crt)" \
  GEMINI_KEY="$(cat /tmp/gemini.key)"

# Ship
fly deploy
fly ips list                     # copy the v4 / v6 anycast IPs
```

Then in Cloudflare DNS for `cbassuarez.com` (DNS-only, gray cloud):

```
ssh.cbassuarez.com      A     <Fly v4>
ssh.cbassuarez.com      AAAA  <Fly v6>
gemini.cbassuarez.com   A     <Fly v4>
gemini.cbassuarez.com   AAAA  <Fly v6>
```

Verify in the wild:

```sh
ssh ssh.cbassuarez.com feed
gmni gemini://gemini.cbassuarez.com/
```

## Notes

- **Public access, optional reply identity.** The SSH server accepts any
  password / public key and exposes application commands, not a shell. A
  key identifies a visitor for replies and message ownership; it does not
  grant administrative access. Writes use the signed worker relay and its
  message rules. The inbox requires the owner's configured key.
- **Self-signed Gemini cert** is normal for the protocol (TOFU model). The
  cert lasts 10 years (`-days 3650`) so you don't have to rotate often.
- **Persistent host key** matters: regenerating it on every deploy makes
  every SSH client see "host key changed" warnings. The `release_command` in
  `fly.toml` materializes the secret to disk on each boot from the same
  stored value, so the key stays stable across deploys.

## Native navigation and photograph

The welcome and the original numbered portfolio share one visit. `ctrl-b`
focuses the sidebar (or opens the compact menu in a narrow terminal). Portfolio
keeps its project marks, menus, source readers and tools; Escape unwinds a
project to portfolio, then to the welcome. Switching away and back preserves
selection and reading position, including a resize while away. Text fields keep
their normal letters; the menu shortcut is handled separately.

The terminal uses white text on a black field with current MTA route-color
accents. String uses the same ordered ten-color identity palette and
first-four-hex-digits mapping as the browser. This changes presentation only.

The portrait at `public/media/portfolio/constructions-tree-night.jpg` is the
user-selected CONSTRUCTIONS tree at night from the CalArts balcony. It is a
whole-image 960 × 1280 rendition of `06_CONSTRUCTIONS_wide-1.jpg` (original
3024 × 4032, SHA256
`bc2bc7c76534da8452d17a0ed2daf743dd42494daf434245c2c0f855107bfa2d`).
No crop, exposure or color change was applied. The embedded terminal copy is
byte-identical to the public rendition. The original remains local and unchanged.
A wide welcome gives it a full-height portrait plate; the image view centers
and fits the complete composition. Native PNG transfer still requires a positive
capability response; the cell renderer remains the fallback.

Every portfolio entry has ASCII artwork at the portfolio's artwork-capable
widths. Existing nus, Tenney, dmosh, VPP and Dex artwork is preserved. Ideum,
research, live surfaces and correspondence have authored line illustrations;
future headings receive a readable labelled ASCII fallback. Each supports the
same finite selection reveal and compact sizes as the original portfolio.
