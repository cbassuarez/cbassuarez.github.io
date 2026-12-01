#!/bin/sh
# Bundle VPP's runtime (src/core.ts of github.com/cbassuarez/viable-prompt-protocol)
# into cli-server/vpp/vpp-core.js, which the portfolio TUI runs with goja.
#   scripts/build-vpp.sh [commit]     (default: the commit pinned below)
set -eu
COMMIT=${1:-96348a56c62128ec5ac5c8af574d073b85fdc5e7}
HERE=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
git clone -q https://github.com/cbassuarez/viable-prompt-protocol "$WORK/vpp"
git -C "$WORK/vpp" checkout -q "$COMMIT"
cat > "$WORK/vpp/vpp-entry.ts" <<'TS'
import { PROTOCOL_VERSION, createInitialState, parseCommand, prepareTurn, formatResponse } from "./src/core";
(globalThis as any).VPP = { PROTOCOL_VERSION, createInitialState, parseCommand, prepareTurn, formatResponse };
TS
ESBUILD=${ESBUILD:-$HERE/node_modules/.bin/esbuild}   # the site's own esbuild, after npm ci
(cd "$WORK/vpp" && "$ESBUILD" vpp-entry.ts --bundle --format=iife --target=es2015 \
  --platform=neutral --main-fields=module,main --outfile="$WORK/vpp-core.js" --log-level=warning)
{
  printf '// VPP v1.5 runtime: src/core.ts of github.com/cbassuarez/viable-prompt-protocol at\n'
  printf '// commit %s, bundled by scripts/build-vpp.sh. Do not edit.\n' "$COMMIT"
  cat "$WORK/vpp-core.js"
} > "$HERE/cli-server/vpp/vpp-core.js"
echo "wrote cli-server/vpp/vpp-core.js from $COMMIT"
