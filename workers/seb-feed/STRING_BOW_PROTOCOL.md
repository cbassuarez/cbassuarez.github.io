# Shared String bow protocol

Uses the existing `/api/string/socket` room. Pluck, cursor, presence and verified
SSH source behaviour retain their current contracts. Old clients ignore the new
`bow` event and additional hello fields.

Client sends:

```js
{ type: "bow", state: "start" | "update" | "end", x, y, pressure }
```

Start and update require finite numeric controls, clamped to0–1. End always
releases this connection's active bow, even when its update bucket is empty;
end does not require controls. Body identity, source, timestamp and id claims
are ignored. The server broadcasts to other sockets:

```js
{ type: "bow", state, id, who, source, t, x, y, pressure }
```

`id` is a server-generated per-connection UUID, distinct from the existing
visitor label `who`. Clients key remote voices by `id` so two tabs sharing
`who` have independent voices. `source` comes from the existing verified
connection metadata (`web` or `ssh`); `t` is server epoch milliseconds.

One active voice per socket; at most64 room voices. Start/update use a64-token
bucket, refilled at64/second. Duplicate start on an active socket becomes
update, preserving the current remote onset. Update without an active bow is
ignored. A start rejected by the room cap creates no active server voice.

Hello adds `bowId` for this connection and, for browser connections, `bows`, an array of currently active
voice snapshots with the same fields except `type`, and `state: "start"`.
This is active state, not musical history. Bow data lives only in hibernation
socket attachments, never in KV or durable room storage; the alarm itself
uses existing Durable Object alarm storage. IDs, source, controls and lease
timestamps survive hibernation, and expired voices are removed before a late
snapshot.

Verified SSH greetings omit `bows`: the native client renders plucks/cursors
and retains its64KiB frame limit. This keeps the existing maximum pluck/cursor
snapshot compatible without a Fly/CLI change. The separate browser lobby still
receives every active bow. All other SSH greeting fields are retained.

Clients send a held-bow update heartbeat every500ms even while stationary.
The lease expires3000ms after the last accepted start/update. The existing
maintenance alarm is moved earlier when necessary to the earliest bow expiry,
rather than waiting for ordinary30-second maintenance. A heartbeat extends
only its own voice. Expiry broadcasts an end to all sockets, including its
owner, with `pressure: 0` and `reason: "stale"`. Explicit release sends the same
end to peers with `reason: "release"`; disconnect/error uses
`reason: "disconnect"`. Releases are idempotent. Disconnect cleanup happens
even when another socket has the same `who`.

Browser requirements: render the local owner immediately and consume remote
events by `id`; never queue or replay bow events across reconnect; release the
local gesture on blur/hide or socket loss and require a fresh gesture after
reconnect. Release all remote voices on socket loss and add a3500ms remote
lease fallback in case the network stalls before an end can arrive. An end is
a normal release envelope, not a forced audio discontinuity. Audio autoplay
permissions still require the page's existing user gesture.

Validation: `node --test workers/seb-feed/test/string-room.test.js` covers the
actual gateway and room with only Cloudflare's WebSocketPair/101 Response
boundaries replaced. It proves protocol/state behaviour, not browser sound or
live Cloudflare delivery. No infra, migration, Go/CLI, or deployment change is
required by this protocol.
