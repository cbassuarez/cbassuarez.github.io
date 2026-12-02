# this person

This installation generates a third-person profile from browser and device
signals, the advertisement served to the participant, and any Google account
information they choose to include. Published profiles and captured images
appear together on a public wall.

The visitor opens a consent dialog before collection starts. After consent,
the page reads supported browser signals, sends configured tracking events
to Google Ads / GA4 and Meta Pixel, and requests a Google Ad Manager ad.
Google sign-in is optional. The review screen lets the participant choose
which returned YouTube activity and profile rows to include.

Collection and publication are separate actions. The participant reviews the
collected information, then can choose **publish to the public wall**.
Publishing requests screen-sharing permission and captures one still image
from the selected tab or window. The page attempts to crop it to the ad,
but the fallback can include the shared page or surface. The stream is
stopped after capture. The image is sent for publication without a separate
image-review step. Cancelling or denying capture stops publication.

The captured image and generated statements become a numbered, public entry.
There is no participant delete control after publication, and anonymity is
not guaranteed. The installation administrator can export or clear the wall.
See [PRIVACY.md](PRIVACY.md) for the collection, capture and retention details.

Browser reads and tracking events do not retrieve an existing Google or Meta
advertising profile. Raw browser history is not exposed to JavaScript;
Topics, when supported, returns browser-generated advertising categories.

## Routes

| URL | Role |
| --- | --- |
| `/labs/this-person/` | The consent surface (the work itself). |
| `/labs/this-person/wall/` | Public wall. |
| `/labs/this-person/gallery/` | Installation helper with wall links and QR. |
| `/labs/this-person/admin/` | Counts, exports, and clear controls. |
| `/labs/this-person/return/` | Legacy stub pointing back to the consent surface. |

## Worker API

| Endpoint | Role |
| --- | --- |
| `GET /api/this-person/config` | Reports admin status and which ad-tech IDs are configured. |
| `POST /api/this-person/web-signals/append` | Accepts the sanitized signal bundle and captured image, generates statements server-side and publishes to the wall. |
| `GET /api/this-person/state` / `socket` | Wall state and live updates. |
| `GET /api/this-person/admin/export`, `POST /api/this-person/admin/clear` | Token-gated admin controls. |

Everything appends through `/web-signals/append`. When `GOOGLE_DP_*` is
configured, the begin button also opens the Google OAuth endpoints
(`google/start?mode=popup`, `google/callback`, `google/job`) in a popup so the
worker can read, on consent, the account's **YouTube subscriptions + liked
videos** (YouTube Data API) and **profile demographics** — gender,
birthday-derived age, employer (People API). The callback fetches these
synchronously, stores only the sanitized candidates as a ready job (no
access/refresh token is ever retained), and — in popup mode — returns a small
HTML page that `postMessage`s the job id back to the opener and closes itself
(the main page never navigates). The client polls `google/job`, then passes the
job id + selected candidate ids on the **single** `/web-signals/append` call,
which merges them into one entry. `google/append` is superseded (left in place,
unused).

The originally-scaffolded Google Data Portability (My Ad Center) read is
deliberately not used: that API is EEA-only and refuses US accounts. The dead
archive-job helpers and `google/append` remain in the worker but are no longer
on the path. The retired `preview` / `append` / `enroll` endpoints return 410.

## Worker configuration

These are all `wrangler secret put`:

```
THIS_PERSON_ADMIN_TOKEN              # gates /admin/clear and /admin/export
THIS_PERSON_GA4_MEASUREMENT_ID       # e.g. G-XXXXXXXXXX — what gtag.js sends to
THIS_PERSON_GOOGLE_ADS_ID            # e.g. AW-XXXXXXXXXX — optional conversion id
THIS_PERSON_META_PIXEL_ID            # numeric Meta Pixel id
```

The Google Ad Manager slot uses `GAM_NETWORK_CODE`, `GAM_AD_UNIT_PATH`,
`GAM_SERVICE_ACCOUNT_EMAIL`, `GAM_SERVICE_ACCOUNT_PRIVATE_KEY`, and optional
`GAM_SLOT_SIZES`.

The optional Google account read needs an OAuth web client with the **YouTube
Data API v3** and **People API** enabled, and these scopes on the consent
screen: `youtube.readonly`, `userinfo.profile`, `user.birthday.read`,
`user.gender.read`, `user.organization.read`. Same five secrets:

```
GOOGLE_DP_CLIENT_ID                  # OAuth 2.0 web client id
GOOGLE_DP_CLIENT_SECRET              # OAuth 2.0 client secret
GOOGLE_DP_REDIRECT_URI               # <worker>/api/this-person/google/callback
GOOGLE_DP_STATE_SECRET               # random string (HMAC key for state/cookie)
GOOGLE_DP_TOKEN_ENCRYPTION_KEY       # random string (AES key for the short-lived job blob)
```

If no ad-tech IDs are configured, collection still reads supported browser
signals after consent, but does not send those advertising beacons. The
participant still makes a separate publication decision and must complete
screen capture before an entry is sent to the wall.

## Storage

The Durable Object stores the public `ExtractedPerson` model: source,
platform hints, sanitized fragments, generated statements, an extraction
summary, the captured image, image dimensions, capture target and capture
time, append order, and an optional visible entry time. Raw fingerprint
values, IP addresses and OAuth tokens are not added as public-entry metadata.
This does not remove information visible in the captured image. Hosting and
advertising providers also process network requests and metadata.

## Local development

```
cd worker
npx wrangler dev

# separate terminal at repo root
npm run build:this-person
npm run dev
```

Open:

```
http://localhost:5173/labs/this-person/?api=http://localhost:8787
```

Without configured ad-tech IDs the page runs the browser reads but won't
load external ad scripts. The Topics API only returns topics in Chromium
browsers, on HTTPS, with a non-incognito profile that has accumulated
observation history.
