# Privacy and consent — this person

This installation generates third-person profiles from browser and device
signals, the advertisement served to the participant, and optional Google
account information. Published profiles and captured images appear together
on a public wall.

Opening the page fetches its configuration. Browser-signal collection,
advertising tags, the ad request and optional Google sign-in begin only after
the participant accepts the consent dialog. Accepting collection does not
publish an entry. The participant reviews the collected information and
makes a separate decision to publish.

## Browser reads and advertising requests

After consent, the page reads the signals supported by the browser, including:

- user-agent client hints, languages, timezone, screen characteristics,
  logical processor count, memory and network information;
- WebGL vendor and renderer, a canvas fingerprint hash and an offline-audio
  fingerprint value;
- privacy preferences and the presence of Privacy Sandbox features;
- history-derived advertising topics if `document.browsingTopics()` is
  available. This API does not expose raw browser history.

When configured, the page sends a Google Ads / GA4 page-view and
`view_this_person` event, sends a Meta Pixel `PageView`, and requests an
advertisement through Google Ad Manager. These are real requests to the
advertising providers. The page displays the configured tag IDs before
collection. Unsupported APIs, blocked tags or an unfilled ad slot can leave
parts of the result empty.

Browser reads and tracking events do not retrieve an existing Google or Meta
advertising profile, purchase history, or information held by other sites.
Advertiser information comes from the ad response and its available
resolution through the Google Ad Manager API.

## Optional Google account access

If enabled, a Google sign-in window opens after consent. The participant can
skip or close it. Completing sign-in allows the work to request the configured
YouTube activity and profile information, including subscriptions, liked
videos and profile demographics. The review screen lists returned rows;
only selected rows are included in the public entry.

OAuth authentication and account requests are processed by the backend.
OAuth tokens are not included in the public entry.

## Screen capture and publication

Selecting **publish to the public wall** requests screen-sharing permission.
The participant chooses a tab or window to share. The page captures a still
image; it does not request audio. The capture stream is stopped after the
image is created.

The page attempts to crop the image to the advertisement, using region
capture or a viewport-based crop when available. If it cannot crop the image,
the captured image may include the shared page or surface. Anything visible
in that image can become public, including identifying information. The
work does not guarantee anonymity or an advertisement-only capture.

After a successful capture, the image and selected information are sent for
publication. The captured image is not a separate review step before that
request. Cancelling or denying screen capture stops publication.

## Public entry and retention

A public entry can contain:

- a sequential entry number and source label;
- sanitized browser, advertising and selected Google account fragments;
- platform hints and third-party host names observed after consent;
- generated third-person statements and an extraction summary;
- the captured image, image dimensions, capture target and capture time;
- an entry time when enabled by the installation configuration.

Entries are public and intended to remain on the wall permanently. There is
no participant control to delete an entry after publication. Installation
administrators can export or clear the wall.

Raw browser fingerprint values, IP addresses and OAuth tokens are not added
as public-entry metadata. This does not remove information visible in a
captured image. Cloudflare, Google, Meta and any served advertising providers
process network requests and associated metadata under their own policies.
