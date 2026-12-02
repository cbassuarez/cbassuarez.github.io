// this person — consented industry-ad-tech read.
//
// One method. The visitor presses a single button, acknowledges a consent
// modal, then the page does exactly what any commercial site does on a normal
// page load: reads the browser fingerprint surface, fires real Google Ads /
// GA4 + Meta Pixel beacons, and renders a Google Ad Manager slot. The slot's
// slotRenderEnded event hands us the advertiserId/lineItemId/creativeId, which
// the worker resolves to display names via the GAM REST API. The result becomes
// a third-person wall entry.

import {
  apiBase,
  appendWebSignals,
  fetchConfig,
  googleDpPopupStartUrl,
  pollGoogleDpJob,
  resolveAdRender,
  type AdRenderRecord,
  type Config,
  type GoogleAdInterestCandidate,
  type ResolvedAdNames,
} from "./lib/api";
import {
  buildAppendPayload,
  collectWebSignals,
  type SignalsConfig,
  type SignalsReading,
} from "./lib/web-signals";
import { renderGamSlot, type GamSlotRender } from "./lib/gam-slot";
import { buildEntry } from "./lib/wall-render";
import { clear, h } from "./lib/dom";
import type { ExtractedSnapshot } from "../../workers/seb-feed/src/this-person/types";

type StepName = "collect" | "review" | "appended";

const STEPS: { id: StepName; label: string }[] = [
  { id: "collect", label: "expose surface" },
  { id: "review", label: "review payload" },
  { id: "appended", label: "publish to public wall" },
];

function stepIndicator(active: StepName): HTMLElement {
  const activeIndex = STEPS.findIndex((s) => s.id === active);
  return h(
    "ol",
    { class: "chamber-steps" },
    ...STEPS.map((step, index) => {
      let stateClass = "chamber-step";
      if (index === activeIndex) stateClass += " is-active";
      else if (index < activeIndex) stateClass += " is-done";
      return h(
        "li",
        { class: stateClass },
        h("span", { class: "chamber-step__n", text: String(index + 1) }),
        h("span", { text: step.label })
      );
    })
  );
}

function chamberPanel(...children: (Node | string | false | null | undefined)[]): HTMLElement {
  return h("section", { class: "chamber-panel" }, ...children);
}

function signalsConfigFromConfig(config: Config): SignalsConfig {
  return {
    googleAds: { ...config.adtech.googleAds },
    metaPixel: { ...config.adtech.metaPixel },
  };
}

function tagsLine(config: Config): string {
  const enabled: string[] = [];
  if (config.adtech.googleAds.enabled && config.adtech.googleAds.id) {
    enabled.push("Google Ads / GA4 (" + config.adtech.googleAds.id + ")");
  }
  if (config.adtech.metaPixel.enabled && config.adtech.metaPixel.id) {
    enabled.push("Meta Pixel (" + config.adtech.metaPixel.id + ")");
  }
  if (config.gam.enabled && config.gam.adUnitPath) {
    enabled.push("Google Ad Manager (" + config.gam.adUnitPath + ")");
  }
  if (enabled.length === 0) {
    return "No real ad-tech IDs are configured on this worker — only the browser-side reads will run.";
  }
  return "This page will fire these real industry tags against this browser: " + enabled.join(" + ") + ".";
}

function readingSection(title: string, lines: string[], emptyNote?: string): HTMLElement {
  return h(
    "section",
    { class: "chamber-panel" },
    h("h2", { class: "flow-title", text: title }),
    lines.length
      ? h(
          "ul",
          { class: "fragment-list" },
          ...lines.map((line) =>
            h(
              "li",
              { class: "fragment" },
              h("span", { class: "fragment__value", text: line })
            )
          )
        )
      : h("p", { class: "flow-text--small", text: emptyNote || "(nothing returned)" })
  );
}

function clientHintsBlock(reading: SignalsReading): HTMLElement {
  const ch = reading.clientHints;
  const lines: string[] = [];
  if (ch.fullBrands.length) lines.push("brands: " + ch.fullBrands.join(", "));
  else if (ch.brands.length) lines.push("brands: " + ch.brands.join(", "));
  if (ch.platform) lines.push("platform: " + ch.platform + (ch.platformVersion ? " " + ch.platformVersion : ""));
  if (ch.architecture || ch.bitness) lines.push("architecture: " + [ch.architecture, ch.bitness].filter(Boolean).join(" "));
  if (ch.model) lines.push("model: " + ch.model);
  if (ch.formFactor.length) lines.push("form factor: " + ch.formFactor.join(", "));
  lines.push("mobile: " + (ch.mobile ? "yes" : "no"));
  return readingSection(
    "client hints",
    lines,
    "this browser does not expose client hints — likely Safari or Firefox."
  );
}

function fingerprintBlock(reading: SignalsReading): HTMLElement {
  const fp = reading.fingerprint;
  const lines: string[] = [
    "language: " + (fp.language || "(unknown)") + (fp.languages.length > 1 ? " (also " + fp.languages.slice(1).join(", ") + ")" : ""),
    "timezone: " + (fp.timezone || "(unknown)"),
    "screen: " + fp.screen.width + "×" + fp.screen.height + " @ " + fp.screen.colorDepth + "-bit / " + fp.screen.pixelRatio + "× dpr",
    "logical cores: " + (fp.hardwareConcurrency || "(unknown)"),
    "device memory: " + (fp.deviceMemory != null ? fp.deviceMemory + " GB" : "(not reported)"),
    "network: " + (fp.connection ? [fp.connection.effectiveType, fp.connection.downlink ? fp.connection.downlink + " Mb/s" : "", fp.connection.rtt != null ? fp.connection.rtt + " ms rtt" : ""].filter(Boolean).join(", ") : "(not reported)"),
    "WebGL: " + ((fp.webglVendor || fp.webglRenderer) ? fp.webglVendor + " / " + fp.webglRenderer : "(masked)"),
    "canvas hash: " + (fp.canvasHashHex || "(unavailable)"),
    "audio hash: " + (fp.audioFingerprint != null ? fp.audioFingerprint.toString().slice(0, 14) : "(unavailable)"),
  ];
  return readingSection("fingerprint surface", lines);
}

function privacyBlock(reading: SignalsReading): HTMLElement {
  const p = reading.privacy;
  const lines: string[] = [
    "Global Privacy Control: " + (p.globalPrivacyControl == null ? "(no signal)" : p.globalPrivacyControl ? "on" : "off"),
    "Do Not Track: " + (p.doNotTrack ?? "(no signal)"),
    "cookies enabled: " + (p.cookieEnabled ? "yes" : "no"),
    "cookieDeprecationLabel: " + (p.cookieDeprecationLabel ?? "(none)"),
    "Attribution Reporting present: " + (p.hasAttributionReporting ? "yes" : "no"),
    "Protected Audience (FLEDGE) present: " + (p.hasProtectedAudience ? "yes" : "no"),
    "Shared Storage present: " + (p.hasSharedStorage ? "yes" : "no"),
    "Private State Tokens present: " + (p.hasPrivateStateTokens ? "yes" : "no"),
    "Storage Access API present: " + (p.storageAccessSupported ? "yes" : "no"),
  ];
  return readingSection("privacy signals + sandbox surface", lines);
}

function firedTagsBlock(reading: SignalsReading): HTMLElement {
  if (!reading.firedTags.length) {
    return h(
      "section",
      { class: "chamber-panel" },
      h("h2", { class: "flow-title", text: "industry tags fired" }),
      h("p", {
        class: "flow-text",
        text: "No real ad-tech IDs were configured, so no outbound beacons were sent. The browser-side reads above still happened.",
      })
    );
  }
  return h(
    "section",
    { class: "chamber-panel" },
    h("h2", { class: "flow-title", text: "industry tags fired against this browser" }),
    ...reading.firedTags.map((tag) =>
      h(
        "div",
        { class: "chamber-panel" },
        h(
          "p",
          { class: "flow-text" },
          (tag.network === "google" ? "Google Ads / GA4" : "Meta Pixel") + " — id " + tag.id + " — event " + tag.event
        ),
        h(
          "ul",
          { class: "fragment-list" },
          ...tag.endpoints.slice(0, 6).map((line) =>
            h(
              "li",
              { class: "fragment" },
              h("span", { class: "fragment__value", text: line })
            )
          )
        )
      )
    ),
    reading.thirdPartyHosts.length
      ? h("p", {
          class: "flow-text--small",
          text: "third-party hosts this page touched after consent: " + reading.thirdPartyHosts.join(", "),
        })
      : false
  );
}

interface AdResult {
  render: GamSlotRender;
  slotNode: HTMLElement;
  resolved: ResolvedAdNames;
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function loadedVideo(video: HTMLVideoElement): Promise<void> {
  if (video.videoWidth > 0 && video.videoHeight > 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("snapshot_timeout")), 5000);
    video.addEventListener(
      "loadedmetadata",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function canvasSnapshotDataUrl(canvas: HTMLCanvasElement): string {
  const candidates: Array<[string, number]> = [
    ["image/webp", 0.72],
    ["image/webp", 0.58],
    ["image/jpeg", 0.68],
    ["image/jpeg", 0.52],
  ];
  for (const [type, quality] of candidates) {
    const dataUrl = canvas.toDataURL(type, quality);
    if (dataUrl.length <= 120000) return dataUrl;
  }
  return canvas.toDataURL("image/jpeg", 0.42);
}

// The snapshot should frame just the served creative, so the crop target is
// the rendered ad element — the GPT iframe, or the slot/placeholder when no
// creative filled — rather than the surrounding .ad-slot-frame chrome.
function adCaptureTarget(frame: HTMLElement | null): HTMLElement | null {
  if (!frame) return null;
  const wide = (el: HTMLElement | null): el is HTMLElement =>
    !!el && el.getBoundingClientRect().width > 24 && el.getBoundingClientRect().height > 24;
  const iframe = frame.querySelector<HTMLElement>("iframe");
  if (wide(iframe)) return iframe;
  const slot = frame.querySelector<HTMLElement>('[id^="this-person-gam-slot-"]');
  if (wide(slot)) return slot;
  const placeholder = frame.querySelector<HTMLElement>(".ad-slot-placeholder");
  return placeholder || frame;
}

async function captureSnapshot(target: HTMLElement | null): Promise<ExtractedSnapshot> {
  const mediaDevices = navigator.mediaDevices as (MediaDevices & {
    getDisplayMedia?: (constraints?: DisplayMediaStreamOptions & Record<string, unknown>) => Promise<MediaStream>;
  });
  if (!mediaDevices?.getDisplayMedia) {
    throw new Error("screen_capture_unavailable");
  }

  const stream = await mediaDevices.getDisplayMedia({
    video: {
      displaySurface: "browser",
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
    } as MediaTrackConstraints & Record<string, unknown>,
    audio: false,
    preferCurrentTab: true,
  } as DisplayMediaStreamOptions & Record<string, unknown>);

  // Region Capture crops the tab stream to the ad element in the browser
  // compositor, so the produced frames are just the served creative — no
  // dependence on mapping viewport coordinates onto the captured surface.
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & {
    cropTo?: (target: unknown) => Promise<void>;
  };
  const cropTargetFactory = (window as unknown as {
    CropTarget?: { fromElement?: (el: Element) => Promise<unknown> };
  }).CropTarget;
  let regionCropped = false;
  if (
    target &&
    typeof cropTargetFactory?.fromElement === "function" &&
    typeof track?.cropTo === "function"
  ) {
    try {
      const cropTarget = await cropTargetFactory.fromElement(target);
      await track.cropTo(cropTarget);
      regionCropped = true;
    } catch {
      regionCropped = false;
    }
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  try {
    await loadedVideo(video);
    await video.play();
    // Let the crop take effect before sampling a frame.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const videoWidth = video.videoWidth;
    const videoHeight = video.videoHeight;
    let sx = 0;
    let sy = 0;
    let sw = videoWidth;
    let sh = videoHeight;
    let targetKind: ExtractedSnapshot["target"] = regionCropped ? "ad_slot" : "page";

    const rect = target?.getBoundingClientRect();
    const viewportRatio = window.innerWidth / Math.max(1, window.innerHeight);
    const videoRatio = videoWidth / Math.max(1, videoHeight);
    const canMapToViewport =
      !regionCropped &&
      !!rect &&
      rect.width > 24 &&
      rect.height > 24 &&
      Math.abs(viewportRatio - videoRatio) < 0.08;

    if (canMapToViewport && rect) {
      const scaleX = videoWidth / window.innerWidth;
      const scaleY = videoHeight / window.innerHeight;
      sx = clamp(rect.left * scaleX, 0, videoWidth - 1);
      sy = clamp(rect.top * scaleY, 0, videoHeight - 1);
      sw = clamp(rect.width * scaleX, 1, videoWidth - sx);
      sh = clamp(rect.height * scaleY, 1, videoHeight - sy);
      targetKind = "ad_slot";
    }

    const maxW = 900;
    const maxH = 700;
    const scale = Math.min(1, maxW / sw, maxH / sh);
    const width = Math.max(1, Math.round(sw * scale));
    const height = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("snapshot_canvas_unavailable");
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
    const dataUrl = canvasSnapshotDataUrl(canvas);
    const mimeType = (dataUrl.match(/^data:(image\/(?:webp|jpeg|png));/)?.[1] ||
      "image/jpeg") as ExtractedSnapshot["mimeType"];
    return {
      dataUrl,
      mimeType,
      width,
      height,
      target: targetKind,
      capturedAt: new Date().toISOString(),
    };
  } finally {
    stopStream(stream);
    video.srcObject = null;
  }
}

function adResolutionLines(result: AdResult): string[] {
  const lines: string[] = [];
  const r = result.render;
  const advertisers = Object.values(result.resolved.advertisers).filter(Boolean);
  const lineItems = Object.values(result.resolved.lineItems).filter(Boolean);
  const orders = Object.values(result.resolved.orders).filter(Boolean);

  if (r.isEmpty) {
    lines.push("no advertiser bid — slot returned empty");
  }
  if (advertisers.length) {
    lines.push("advertiser: " + advertisers.join(", "));
  } else if (r.advertiserId) {
    lines.push("advertiser id: " + r.advertiserId + " (name unresolved)");
  }
  if (lineItems.length) lines.push("line item: " + lineItems.join(", "));
  if (orders.length) lines.push("order: " + orders.join(", "));
  if (r.creativeId) {
    const creativeName = result.resolved.creatives[r.creativeId];
    lines.push("creative: " + (creativeName || r.creativeId));
  }
  if (r.size) lines.push("size: " + r.size[0] + "×" + r.size[1]);
  if (r.thirdPartyHosts.length) {
    lines.push("touched hosts: " + r.thirdPartyHosts.slice(0, 6).join(", "));
  }
  return lines;
}

function adSlotPlaceholder(config: Config, ad: AdResult | null): HTMLElement {
  const placeholder = h("div", { class: "ad-slot-placeholder" });
  const primary = config.gam.sizes[0] || [300, 250];
  placeholder.style.setProperty("--ad-slot-width", primary[0] + "px");
  placeholder.style.setProperty("--ad-slot-height", primary[1] + "px");

  let label = "ad slot";
  let note = "";
  if (!config.gam.enabled) {
    label = "ad slot — GAM not configured";
    note =
      "Google Ad Manager is not configured on this worker. When it is, the real GAM creative renders here and the winning advertiser becomes an entry claim.";
  } else if (ad?.render.isEmpty) {
    label = "ad slot — no fill";
    note = "no advertiser bid for this impression. the slot was put up for auction and nothing cleared.";
  } else if (ad === null) {
    label = "ad slot — failed to render";
    note =
      "the slot did not render. an upstream block (ad blocker, network) prevented gpt.js from loading or the slot from filling.";
  } else {
    label = "ad slot — empty";
  }

  placeholder.appendChild(h("p", { class: "ad-slot-placeholder__label", text: label }));
  placeholder.appendChild(
    h("p", { class: "ad-slot-placeholder__dim", text: primary[0] + " × " + primary[1] })
  );
  if (note) {
    placeholder.appendChild(h("p", { class: "ad-slot-placeholder__note", text: note }));
  }
  return placeholder;
}

function adSlotBlock(config: Config, ad: AdResult | null): HTMLElement {
  const wrapper = h(
    "section",
    { class: "chamber-panel" },
    h("h2", { class: "flow-title", text: "the ad Google served to this person" }),
    h("p", {
      class: "flow-text--small",
      text:
        "The advertisement returned for this slot. Advertiser information is included when it can be resolved.",
    })
  );

  const frame = h("div", { class: "ad-slot-frame" });
  const liveSlot = ad?.slotNode && !ad.render.isEmpty ? ad.slotNode : null;
  if (liveSlot) {
    frame.appendChild(liveSlot);
  } else {
    frame.appendChild(adSlotPlaceholder(config, ad));
  }
  wrapper.appendChild(frame);

  const lines = ad ? adResolutionLines(ad) : [];
  if (lines.length) {
    wrapper.appendChild(
      h(
        "ul",
        { class: "fragment-list" },
        ...lines.map((line) =>
          h(
            "li",
            { class: "fragment" },
            h("span", { class: "fragment__value", text: line })
          )
        )
      )
    );
  }
  return wrapper;
}

interface CollectingView {
  panel: HTMLElement;
  adFrame: HTMLElement | null;
  leftColumn: HTMLElement | null;
  rightColumn: HTMLElement | null;
}

function showCollecting(root: HTMLElement, message: string, adStage?: HTMLElement): CollectingView {
  document.body.classList.remove("is-reviewing");
  clear(root);
  if (adStage) {
    const leftColumn = h(
      "section",
      { class: "review-column review-column--primary" },
      h("h1", { class: "flow-title", text: "exposing the surface" }),
      h("p", { class: "flow-working", text: message })
    );
    const adFrame = h("div", { class: "ad-slot-frame" });
    adFrame.appendChild(adStage);
    leftColumn.appendChild(adFrame);
    const rightColumn = h("section", { class: "review-column review-column--secondary" });
    const panel = h(
      "div",
      { class: "review-layout review-layout--collecting" },
      stepIndicator("collect"),
      leftColumn,
      rightColumn
    );
    root.append(panel);
    return { panel, adFrame, leftColumn, rightColumn };
  }

  const panel = chamberPanel(
    stepIndicator("collect"),
    h("h1", { class: "flow-title", text: "exposing the surface" }),
    h("p", { class: "flow-working", text: message })
  );
  root.append(panel);
  return { panel, adFrame: null, leftColumn: null, rightColumn: null };
}

function showFailure(root: HTMLElement, message: string, retry: () => void): void {
  document.body.classList.remove("is-reviewing");
  clear(root);
  root.append(
    chamberPanel(
      h("h1", { class: "flow-title", text: "extraction failed" }),
      h("p", { class: "flow-text", text: message }),
      h("p", { class: "flow-text--small", text: "nothing was published." }),
      h(
        "div",
        { class: "flow-actions" },
        h("button", {
          class: "action action--primary",
          type: "button",
          text: "start again",
          onClick: retry,
        }),
        h("a", { class: "action action--quiet", href: "wall/", text: "view the public wall" }),
        h("a", { class: "action action--quiet", href: "/", text: "home" })
      )
    )
  );
}

function adLinesList(lines: string[]): HTMLElement {
  return h(
    "ul",
    { class: "fragment-list" },
    ...lines.map((line) =>
      h(
        "li",
        { class: "fragment" },
        h("span", { class: "fragment__value", text: line })
      )
    )
  );
}

function preparePreservedAdFrame(
  frame: HTMLElement,
  config: Config,
  ad: AdResult | null
): void {
  const liveSlot = ad?.slotNode && !ad.render.isEmpty && frame.contains(ad.slotNode)
    ? ad.slotNode
    : null;
  if (liveSlot) return;
  clear(frame);
  frame.appendChild(adSlotPlaceholder(config, ad));
}

function diagnosticsBlock(reading: SignalsReading, adLines: string[]): HTMLElement {
  const body: (Node | false)[] = [
    adLines.length
      ? h(
          "section",
          { class: "diagnostics__section" },
          h("h3", { class: "diagnostics__title", text: "ad slot event" }),
          adLinesList(adLines)
        )
      : false,
    clientHintsBlock(reading),
    fingerprintBlock(reading),
    privacyBlock(reading),
    firedTagsBlock(reading),
  ];
  return h(
    "details",
    { class: "diagnostics" },
    h("summary", { class: "diagnostics__summary", text: "diagnostics" }),
    h("div", { class: "diagnostics__body" }, ...body)
  );
}

function showReview(
  root: HTMLElement,
  config: Config,
  reading: SignalsReading,
  ad: AdResult | null,
  google: GoogleController,
  collectingView?: CollectingView
): void {
  document.body.classList.add("is-reviewing");
  const payload = buildAppendPayload(reading);
  if (ad) payload.adRender = ad.render;

  // Preview claims: use resolved ad/account claims so the visible review stays
  // about the remembered object. Device rows and tag plumbing live in the
  // diagnostics disclosure below.
  const previewClaims: Array<{
    sentence: string;
    sourceNote: string;
    fragments: string[];
    intensity: "banal" | "aspirational" | "contradictory" | "institutional" | "ugly" | "intimate";
  }> = [];

  if (ad) {
    for (const name of Object.values(ad.resolved.advertisers).filter(Boolean)) {
      previewClaims.push({
        sentence: "this person likes " + name,
        sourceNote: "Google Ad Manager: advertiser bid",
        fragments: [name],
        intensity: "banal",
      });
    }
    if (ad.render.isEmpty && Object.keys(ad.resolved.advertisers).length === 0) {
      previewClaims.push({
        sentence: "this person was not worth bidding on",
        sourceNote: "Google Ad Manager: no fill",
        fragments: [],
        intensity: "institutional",
      });
    }
  }

  const appendButton = h("button", {
    class: "action action--primary action--large",
    type: "button",
    text: "publish to the public wall",
  }) as HTMLButtonElement;
  const message = h("p", { class: "flow-text", text: "" });

  appendButton.addEventListener("click", async () => {
    appendButton.disabled = true;
    appendButton.textContent = "capturing snapshot…";
    message.textContent = "Choose a tab or window to capture. The image may include the shared page if the advertisement cannot be cropped.";
    let snapshot: ExtractedSnapshot;
    try {
      const frame =
        collectingView?.adFrame?.isConnected
          ? collectingView.adFrame
          : (root.querySelector(".ad-slot-frame") as HTMLElement | null);
      snapshot = await captureSnapshot(adCaptureTarget(frame));
    } catch (err) {
      appendButton.disabled = false;
      appendButton.textContent = "publish to the public wall";
      const reason = (err as Error)?.name === "NotAllowedError"
        ? "capture was canceled."
        : ((err as Error)?.message || "snapshot failed.");
      message.textContent = "snapshot not captured: " + reason + " nothing was published.";
      return;
    }
    appendButton.textContent = "publishing…";
    message.textContent = "";
    const selection = google.getSelection();
    const body = selection
      ? { ...payload, snapshot, googleJobId: selection.jobId, candidateIds: selection.candidateIds }
      : { ...payload, snapshot };
    try {
      const person = await appendWebSignals(body);
      document.body.classList.remove("is-reviewing");
      clear(root);
      root.append(
        chamberPanel(
          stepIndicator("appended"),
          h("h1", { class: "flow-title", text: "this person has been published." }),
          h("p", { class: "flow-done-id", text: "this person #" + person.id }),
          buildEntry(person.id, person.source, person.claims, {
            snapshot: person.snapshot || null,
            summary: person.extractionSummary,
          }),
          h(
            "div",
            { class: "flow-actions" },
            h("a", { class: "action action--primary", href: "wall/", text: "view the public wall" }),
            h("a", { class: "action action--quiet", href: "/", text: "home" }),
            h("a", { class: "action action--quiet", href: "./", text: "do this again with a different browser" })
          )
        )
      );
    } catch (err) {
      appendButton.disabled = false;
      appendButton.textContent = "publish to the public wall";
      message.textContent = "publication failed: " + ((err as Error)?.message || "unknown");
    }
  });

  const headerNodes = [
    h("h1", { class: "flow-title", text: "review the collected information" }),
    h("p", {
      class: "flow-text",
      text: "Review the browser signals, advertising response and any selected Google account details. Publishing requests a screen capture and saves the image and generated statements to the public wall.",
    }),
  ];

  const introNodes = [
    h("h2", { class: "flow-title", text: "the ad Google served to this person" }),
    h("p", {
      class: "flow-text--small",
      text:
        "The advertisement returned for this slot. Advertiser information is included when it can be resolved.",
    }),
  ];

  const adLines = ad ? adResolutionLines(ad) : [];
  const rightNodes: (Node | false)[] = [
    google.enabled ? google.el : false,
    h(
      "section",
      { class: "chamber-panel" },
      h("h2", { class: "flow-title", text: "preview of the public entry" }),
      previewClaims.length
        ? buildEntry("####", "ad_preferences_surface", previewClaims, {
            summary: "Preview of the generated statements. Selected Google account rows are included when you publish.",
          })
        : h("p", { class: "flow-text--small", text: "The entry includes the captured image and any selected Google account rows." })
    ),
    h("div", { class: "flow-actions" }, appendButton),
    message,
    h(
      "div",
      { class: "flow-actions" },
      h("a", { class: "action action--quiet", href: "wall/", text: "view the public wall" }),
      h("a", { class: "action action--quiet", href: "/", text: "home" }),
      h("a", { class: "action action--quiet", href: "./", text: "start over" })
    ),
    diagnosticsBlock(reading, adLines),
  ];

  const panel = collectingView?.panel || null;
  const adFrame = collectingView?.adFrame || null;
  const leftColumn = collectingView?.leftColumn || null;
  const rightColumn = collectingView?.rightColumn || null;
  if (
    panel?.isConnected &&
    adFrame?.isConnected &&
    leftColumn?.isConnected &&
    rightColumn?.isConnected &&
    root.contains(panel)
  ) {
    panel.className = "review-layout";
    for (const child of [...leftColumn.childNodes]) {
      if (child !== adFrame) child.remove();
    }
    clear(rightColumn);
    preparePreservedAdFrame(adFrame, config, ad);
    for (const node of introNodes) {
      leftColumn.insertBefore(node, adFrame);
    }
    for (const node of rightNodes) {
      if (node) rightColumn.appendChild(node);
    }
    panel.querySelector(".review-header")?.remove();
    const reviewHeader = h("div", { class: "review-header" }, ...headerNodes);
    panel.insertBefore(reviewHeader, leftColumn);
    const existingSteps = panel.querySelector(".chamber-steps");
    if (existingSteps) existingSteps.replaceWith(stepIndicator("review"));
    else panel.insertBefore(stepIndicator("review"), reviewHeader);
    return;
  }

  const leftColumnFallback = h("section", { class: "review-column review-column--primary" }, ...introNodes);
  const frame = h("div", { class: "ad-slot-frame" });
  const liveSlot = ad?.slotNode && !ad.render.isEmpty ? ad.slotNode : null;
  if (liveSlot) frame.appendChild(liveSlot);
  else frame.appendChild(adSlotPlaceholder(config, ad));
  leftColumnFallback.appendChild(frame);

  clear(root);
  root.append(
    h(
      "div",
      { class: "review-layout" },
      stepIndicator("review"),
      h("div", { class: "review-header" }, ...headerNodes),
      leftColumnFallback,
      h("section", { class: "review-column review-column--secondary" }, ...rightNodes)
    )
  );

  void config;
}

async function runUnifiedFlow(root: HTMLElement, config: Config): Promise<void> {
  // The Google popup MUST open synchronously in this user-gesture turn (this
  // function is called directly from the consent button's click), or the
  // browser blocks it. Open it first, then run the silent reads; both proceed
  // concurrently and converge in the one combined review.
  const google = startGooglePopup(config);

  const shouldRenderGam = !!(config.gam.enabled && config.gam.networkCode && config.gam.adUnitPath);
  const slotStage = shouldRenderGam ? h("div", { class: "ad-slot-stage" }) : null;
  const collectingView = showCollecting(
    root,
    "asking the browser what it tells advertisers…",
    slotStage || undefined
  );

  // Run web-signals collection and the GAM slot render in parallel. The slot
  // needs to be visible when GPT evaluates it, so the collect panel owns a
  // real slot frame and the review panel adopts the live node after render.

  let signals: SignalsReading | null = null;
  let ad: AdResult | null = null;

  const signalsTask = collectWebSignals(signalsConfigFromConfig(config))
    .then((reading) => {
      signals = reading;
    })
    .catch((err) => {
      throw new Error("collect_failed:" + ((err as Error)?.message || "unknown"));
    });

  const adTask =
    shouldRenderGam && slotStage
      ? renderGamSlot(slotStage, {
          networkCode: config.gam.networkCode as string,
          adUnitPath: config.gam.adUnitPath as string,
          sizes: config.gam.sizes,
        })
          .then(async (render) => {
            const resolved = await resolveAdRender(render);
            ad = {
              render,
              slotNode: slotStage.firstElementChild as HTMLElement,
              resolved,
            };
          })
          .catch(() => {
            // ad failure should not block append; the entry just has no
            // brand-from-ad row
            ad = null;
          })
      : Promise.resolve();

  try {
    await Promise.all([signalsTask, adTask]);
  } catch (err) {
    slotStage?.remove();
    google.cancel();
    showFailure(root, (err as Error)?.message || "the collection step failed.", () =>
      showStart(root, config)
    );
    return;
  }

  if (!signals) {
    slotStage?.remove();
    google.cancel();
    showFailure(root, "the collection step returned nothing.", () => showStart(root, config));
    return;
  }

  showReview(root, config, signals, ad, google, collectingView);
}

function showConsentModal(
  config: Config,
  onAccept: () => void,
  onCancel: () => void
): void {
  const overlay = h("div", {
    class: "consent-overlay",
    role: "dialog",
    "aria-modal": "true",
    "aria-labelledby": "consent-title",
  });
  const networks = [
    config.adtech.googleAds.enabled ? "Google Ads / GA4" : "",
    config.adtech.metaPixel.enabled ? "Meta Pixel" : "",
  ].filter(Boolean);
  const list = h(
    "ul", { class: "consent-list" },
    h("li", {}, "Read ", h("strong", { text: "browser and device signals" }),
      ", including client hints, fingerprint and Privacy Sandbox signals."),
    networks.length
      ? h("li", {}, "Send tracking events to ", h("strong", { text: networks.join(" and ") }), ".")
      : h("li", {}, "No advertising tracking tags are configured; only browser-side reads will run."),
    config.gam.enabled
      ? h("li", {}, "Request an advertisement through ", h("strong", { text: "Google Ad Manager" }),
          " and resolve the winning advertiser's name when available.")
      : false,
    config.googleDp.enabled
      ? h("li", {}, "Offer ", h("strong", { text: "optional Google sign-in" }),
          ". You choose which returned YouTube activity and profile details to include.")
      : false,
    h("li", {}, "Show the collected information for ", h("strong", { text: "review before publication" }), ".")
  );
  const expectations = h(
    "ul", { class: "consent-list consent-list--quiet" },
    h("li", {}, h("strong", { text: "Screen capture: " }),
      "publishing asks you to share a tab or window. The page attempts to crop the image to the advertisement. If cropping is unavailable, the image may include the shared page or surface. Anything visible in the captured image is published."),
    h("li", {}, h("strong", { text: "Permanent public entry: " }),
      "the captured image and generated statements are stored as a numbered entry on the public wall. There is no delete-after-publish."),
    h("li", {}, h("strong", { text: "Account access: " }),
      "browser reads and tracking events do not retrieve an existing Google or Meta advertising profile. Account information is included only through the optional Google sign-in and your selected rows.")
  );

  const dialog = h(
    "div",
    { class: "consent-dialog" },
    h("div", { class: "consent-heading" },
      h("h2", { class: "consent-title", id: "consent-title", text: "consent" })),
    h("p", { class: "consent-intro", text: "If you continue, this page will:" }),
    h("div", { class: "consent-columns" },
      h("section", {}, h("h3", { text: "Collection and review" }), list),
      h("section", {}, h("h3", { text: "Publication" }), expectations)),
    h(
      "div",
      { class: "flow-actions consent-actions" },
      h("button", {
        class: "action",
        type: "button",
        text: "leave",
        onClick: () => {
          overlay.remove();
          onCancel();
        },
      }),
      h("button", {
        class: "action action--primary",
        type: "button",
        text: "i understand — begin extraction",
        onClick: () => {
          overlay.remove();
          onAccept();
        },
      })
    )
  );

  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  // Start at the disclosures, including on phones where the dialog scrolls.
  dialog.setAttribute("tabindex", "-1");
  dialog.focus({ preventScroll: true });
  dialog.scrollTop = 0;

  function escapeHandler(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      overlay.remove();
      document.removeEventListener("keydown", escapeHandler);
      onCancel();
    }
  }
  document.addEventListener("keydown", escapeHandler);
}

function showStart(root: HTMLElement, config: Config): void {
  document.body.classList.remove("is-reviewing");
  clear(root);

  const beginButton = h("button", {
    class: "action action--primary action--large",
    type: "button",
    text: "begin extraction",
    onClick: () => {
      showConsentModal(
        config,
        () => {
          void runUnifiedFlow(root, config);
        },
        () => {
          // user backed out; leave them on the landing
        }
      );
    },
  });

  root.append(
    h("section", { class: "hero" },
      h("h1", { class: "hero__title", text: "this person" }),
      h("p", { class: "hero__core", text: "This installation generates a third-person profile from browser signals, the advertisement served to you, and any Google account information you choose to provide. Submitted profiles are displayed together on a public wall." }),
      h("p", { class: "hero__participation", text: "If you take part, this page reads browser and device signals, sends tracking events to Google and Meta, and requests an advertisement from Google. Connecting a Google account is optional; you choose which returned YouTube activity and profile details to include." }),
      h("p", { class: "hero__participation", text: "You review the collected information before deciding whether to publish. Publishing requests a screen capture of the tab or window you share. The captured image and generated statements become a numbered, permanent entry on the public wall." }),
      h("div", { class: "hero__actions" }, beginButton,
        h("a", { href: "wall/", text: "view the public wall" })),
      h("p", { class: "hero__tags", text: tagsLine(config) })
    )
  );
}

function currentReturnTo(): string {
  return location.origin + location.pathname + location.search;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function googleErrorText(code: string): string {
  switch (code) {
    case "access_denied":
      return "you declined the Google sign-in, so nothing from your account was read.";
    case "unconfigured":
      return "the Google sign-in is not configured on this worker.";
    case "rate_limited":
      return "too many Google attempts just now — wait a moment and retry.";
    case "bad_state":
    case "bad_cookie":
      return "the sign-in round-trip expired or did not match. retry.";
    case "popup_blocked":
      return "the sign-in window was blocked. allow popups for this site and retry.";
    case "closed":
      return "the sign-in window closed before finishing.";
    case "timeout":
      return "Google did not answer in time. retry.";
    case "network":
      return "the connection to the worker dropped while reading your account.";
    default:
      return "the Google sign-in did not complete (" + code + ").";
  }
}

// Renders the checkbox list of Google candidates; toggling mutates `selected`.
function googleCandidateList(
  candidates: GoogleAdInterestCandidate[],
  selected: Set<string>
): HTMLElement {
  const rows = candidates.map((candidate) => {
    const checkbox = h("input", {
      type: "checkbox",
      class: "google-candidate__check",
    }) as HTMLInputElement;
    checkbox.checked = selected.has(candidate.id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selected.add(candidate.id);
      else selected.delete(candidate.id);
    });
    return h(
      "li",
      { class: "google-candidate" },
      h(
        "label",
        { class: "google-candidate__label" },
        checkbox,
        h("span", { class: "google-candidate__claim", text: candidate.claimSentence })
      ),
      h("p", {
        class: "flow-text--small",
        text: candidate.sourceNote + (candidate.evidenceTitle ? " — " + candidate.evidenceTitle : ""),
      })
    );
  });
  return h("ul", { class: "google-candidate-list" }, ...rows);
}

type GoogleState = "disabled" | "pending" | "ready" | "empty" | "skipped" | "failed";

// The Google account read runs in a popup so the main page never navigates.
// The controller owns the popup lifecycle, a live section node for the review,
// and the visitor's candidate selection. It degrades gracefully: if the popup
// is blocked, times out, errors, or the account/region can't, the section says
// so and the single append simply proceeds with the silent read.
interface GoogleController {
  enabled: boolean;
  el: HTMLElement;
  getSelection(): { jobId: string; candidateIds: string[] } | null;
  cancel(): void;
}

function startGooglePopup(config: Config): GoogleController {
  const el = h("section", { class: "chamber-panel google-section" });
  const selected = new Set<string>();

  if (!config.googleDp.enabled) {
    return { enabled: false, el, getSelection: () => null, cancel: () => {} };
  }

  let state: GoogleState = "pending";
  let jobId = "";
  let errorCode = "";
  let candidates: GoogleAdInterestCandidate[] = [];
  let popup: Window | null = null;
  let popupTimer: ReturnType<typeof setTimeout> | null = null;
  let done = false;

  const apiOrigin = (() => {
    try {
      return new URL(apiBase()).origin;
    } catch {
      return "";
    }
  })();

  function retryButton(label: string): HTMLElement {
    return h(
      "div",
      { class: "flow-actions" },
      h("button", {
        class: "action action--link",
        type: "button",
        text: label,
        onClick: () => openPopup(),
      })
    );
  }

  const render = (): void => {
    clear(el);
    el.append(h("h2", { class: "flow-title", text: "what your Google account hands over" }));
    if (state === "pending") {
      el.append(
        h("p", { class: "flow-working", text: "waiting for Google sign-in in the popup window…" }),
        h("p", {
          class: "flow-text--small",
          text: "finish signing in there and this fills with your YouTube subscriptions + likes and profile demographics. you can append without it.",
        }),
        retryButton("open the sign-in window again")
      );
      return;
    }
    if (state === "ready") {
      el.append(
        h("p", {
          class: "flow-text--small",
          text: "pulled live from your account on consent. uncheck anything you don't want published.",
        }),
        googleCandidateList(candidates, selected)
      );
      return;
    }
    if (state === "empty") {
      el.append(
        h("p", {
          class: "flow-text--small",
          text: "Google returned nothing readable — little YouTube activity, or no profile fields set. appending the browser read only.",
        })
      );
      return;
    }
    el.append(
      h("p", {
        class: "flow-text--small",
        text:
          state === "skipped"
            ? "Google sign-in was not completed. appending the browser read only."
            : googleErrorText(errorCode),
      }),
      retryButton("try the Google sign-in")
    );
  };

  const poll = async (id: string): Promise<void> => {
    const startedAt = Date.now();
    const maxMs = 90 * 1000;
    for (;;) {
      let result;
      try {
        result = await pollGoogleDpJob(id);
      } catch {
        state = "failed";
        errorCode = "network";
        render();
        return;
      }
      if (result.state === "in_progress") {
        if (Date.now() - startedAt > maxMs) {
          state = "failed";
          errorCode = "timeout";
          render();
          return;
        }
        await delay(1500);
        continue;
      }
      if (result.state === "failed") {
        state = "failed";
        errorCode = result.error || "failed";
        render();
        return;
      }
      if (result.state === "empty") {
        state = "empty";
        render();
        return;
      }
      candidates = result.candidates;
      for (const candidate of candidates) selected.add(candidate.id);
      jobId = id;
      state = "ready";
      render();
      return;
    }
  };

  const onMessage = (ev: MessageEvent): void => {
    if (apiOrigin && ev.origin !== apiOrigin) return;
    const data = ev.data as { type?: string; jobId?: string; error?: string } | null;
    if (!data || data.type !== "this-person-google") return;
    done = true;
    if (popupTimer) clearTimeout(popupTimer);
    if (data.error) {
      state = "failed";
      errorCode = data.error;
      render();
      return;
    }
    if (data.jobId) {
      state = "pending";
      render();
      void poll(data.jobId);
    }
  };

  function openPopup(): void {
    done = false;
    window.addEventListener("message", onMessage);
    popup = window.open(
      googleDpPopupStartUrl(currentReturnTo()),
      "tp_google",
      "popup,width=480,height=760"
    );
    if (!popup) {
      state = "skipped";
      errorCode = "popup_blocked";
      render();
      return;
    }
    state = "pending";
    render();
    if (popupTimer) clearTimeout(popupTimer);
    popupTimer = setTimeout(() => {
      if (done || state !== "pending") return;
      state = "skipped";
      errorCode = "timeout";
      render();
    }, 90 * 1000);
  }

  openPopup();

  return {
    enabled: true,
    el,
    getSelection: () =>
      state === "ready" && jobId && selected.size > 0
        ? { jobId, candidateIds: [...selected] }
        : null,
    cancel: () => {
      window.removeEventListener("message", onMessage);
      if (popupTimer) clearTimeout(popupTimer);
      try {
        popup?.close();
      } catch {
        // ignore
      }
    },
  };
}

async function main(): Promise<void> {
  const root = document.getElementById("root");
  if (!root) return;
  showCollecting(root, "loading…");
  let config: Config;
  try {
    config = await fetchConfig();
  } catch {
    config = {
      adminEnabled: false,
      persistence: "unknown",
      adtech: {
        enabled: false,
        googleAds: { enabled: false, id: null, label: null },
        metaPixel: { enabled: false, id: null },
      },
      gam: { enabled: false, networkCode: null, adUnitPath: null, sizes: [[300, 250]] },
      googleDp: { enabled: false },
    };
  }

  showStart(root, config);
}

void main();
