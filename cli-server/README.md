# cli-server

The SSH and Gemini front-end for cbassuarez.com. The default SSH visit prints
a letter and closes; the portfolio and String take an interactive terminal.
Gemini offers reading, messages and links into the browser/SSH pieces. Public
reading needs no account; owner actions require an allowlisted SSH public key.
Both surfaces share a content layer that fetches state from the Cloudflare worker.

```
ssh ssh.cbassuarez.com              # the hand-typed letter
ssh portfolio@ssh.cbassuarez.com    # interactive portfolio; q leaves
ssh -t ssh.cbassuarez.com string    # play String; q leaves
ssh ssh.cbassuarez.com feed         # what's been happening online today
ssh ssh.cbassuarez.com room         # /404 anteroom state
ssh ssh.cbassuarez.com works        # list of works
ssh ssh.cbassuarez.com contact      # how to reach
ssh ssh.cbassuarez.com version      # build label
ssh ssh.cbassuarez.com status       # seb's latest public line

gemini://gemini.cbassuarez.com/     # the letter (with => links)
```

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
that they agree.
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
ssh -p 2222 anyone@localhost                # letter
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
