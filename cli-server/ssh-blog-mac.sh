#!/bin/sh
# Read the source with: ssh blog@ssh.cbassuarez.com mac
# Run for this visit:   ssh blog@ssh.cbassuarez.com mac | sh
# Use macOS system tools only. No files, shell profile or SSH settings to install.
start_blog_reader() {
  if [ "$(/usr/bin/uname -s)" != Darwin ] || [ ! -x /usr/bin/osascript ] || [ ! -t 1 ]; then
    echo 'Use this player in a Mac terminal. For plain SSH, run ssh blog@ssh.cbassuarez.com' >&2
    return 2
  fi
  set -o pipefail
  player=$(/bin/cat <<'JAVASCRIPT'
ObjC.import("AppKit")
ObjC.import("WebKit")
ObjC.bindFunction("exit", ["void", ["int"]])

const page = "https://cbassuarez.com/blog/continue/"
const app = $.NSApplication.sharedApplication
app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
const input = $.NSFileHandle.fileHandleWithStandardInput
const center = $.NSNotificationCenter.defaultCenter
let panel = null, web = null, pendingPlay = false

function releasePlayer() {
    if (!panel) return
    center.removeObserverNameObject(events, $.NSWindowWillCloseNotification, panel)
    pendingPlay = false
    web.stopLoading
    web.configuration.userContentController.removeScriptMessageHandlerForName("walkReady")
    web.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString("about:blank")))
    web = panel = null
}

function closePlayer() {
    if (panel) panel.close
}

function openPlayer(key) {
    closePlayer()
    const settings = $.WKWebViewConfiguration.alloc.init
    settings.websiteDataStore = $.WKWebsiteDataStore.nonPersistentDataStore
    settings.applicationNameForUserAgent = "ContinueSSH/1"
    settings.mediaTypesRequiringUserActionForPlayback = 0
    settings.userContentController.addScriptMessageHandlerName(events, "walkReady")
    const rect = $.NSMakeRect(0, 0, 480, 358)
    web = $.WKWebView.alloc.initWithFrameConfiguration(rect, settings)
    const style = $.NSWindowStyleMaskTitled | $.NSWindowStyleMaskClosable | $.NSWindowStyleMaskNonactivatingPanel
    panel = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(rect, style, $.NSBackingStoreBuffered, false)
    panel.title = "Jean Rondeau and the Bowery"
    panel.releasedWhenClosed = false
    panel.hidesOnDeactivate = false
    panel.level = $.NSFloatingWindowLevel
    panel.collectionBehavior = $.NSWindowCollectionBehaviorMoveToActiveSpace | $.NSWindowCollectionBehaviorFullScreenAuxiliary
    panel.contentView = web
    const area = $.NSScreen.mainScreen.visibleFrame
    panel.setFrameOrigin($.NSMakePoint(area.origin.x + area.size.width - 496, area.origin.y + 16))
    center.addObserverSelectorNameObject(events, "closing:", $.NSWindowWillCloseNotification, panel)
    pendingPlay = true
    panel.orderFrontRegardless
    const url = $.NSURL.URLWithString(page + "#ssh=" + key + "&panel")
    web.loadRequest($.NSURLRequest.requestWithURL(url))
}

// Only accept a session key. Never use the server messages as commands or URLs.
function receive(line) {
    if (line === "WALK_CLOSE") { closePlayer(); return }
    const match = /^WALK_OPEN\t((?:local|[0-9a-f]{14,32})\.[0-9a-f]{64})$/.exec(line)
    if (match) { openPlayer(match[1]); return }
    if (!line.startsWith("WALK_")) console.log(line.replace(/[\x00-\x1f\x7f-\x9f]/g, ""))
}

let line = "", skip = false
function readEvents() {
    const bytes = input.availableData
    const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(bytes, $.NSISOLatin1StringEncoding))
    if (!text) { closePlayer(); $.exit(0) }
    for (let i = 0; i < text.length; i++) {
        if (text[i] === "\n") {
            if (!skip) receive(line)
            line = ""
            skip = false
        } else if (line.length < 4096) line += text[i]
        else skip = true
    }
    input.waitForDataInBackgroundAndNotify
}

ObjC.registerSubclass({
    name: "ContinueReader",
    methods: {
        "read:": {types: ["void", ["id"]], implementation: function () {
            try { readEvents() }
            catch (error) { console.log("Player: " + error.message); $.exit(1) }
        }},
        "closing:": {types: ["void", ["id"]], implementation: releasePlayer},
        "userContentController:didReceiveScriptMessage:": {
            types: ["void", ["id", "id"]],
            implementation: function (controller, message) {
                // One initial p, delivered after the two sources are ready.
                if (!pendingPlay || !web || !message.frameInfo.isMainFrame ||
                    !message.webView.isEqual(web) || ObjC.unwrap(message.name) !== "walkReady" ||
                    ObjC.unwrap(web.URL.absoluteString).split("#")[0] !== page) return
                pendingPlay = false
                web.evaluateJavaScriptCompletionHandler("window.playSSHWalk()", function () {})
            }
        }
    }
})
const events = $.ContinueReader.alloc.init
center.addObserverSelectorNameObject(events, "read:", $.NSFileHandleDataAvailableNotification, input)
input.waitForDataInBackgroundAndNotify
app.run
JAVASCRIPT
  ) || return 1
  # The first SSH session supplied this script on stdin. Give the interactive
  # session the original terminal and route only its stderr to the local panel.
  exec 3</dev/tty 4>&1
  /usr/bin/ssh -t -o ClearAllForwardings=yes -o ForwardAgent=no -o ForwardX11=no \
    -o IdentityAgent=none -o PubkeyAuthentication=no -- blog@ssh.cbassuarez.com --player \
    <&3 2>&1 >&4 3<&- 4>&- |
    /usr/bin/osascript -l JavaScript -e "$player" 3<&- 4>&-
}
start_blog_reader
