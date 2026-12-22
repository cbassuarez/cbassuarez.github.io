#!/bin/bash
# Bundles the page's reading of a bass for the SSH server. Run it after changing music.js, figures.js,
# character.js or presets.js in public/labs/continuonet, then deploy cli-server.
set -euo pipefail
cd "$(dirname "$0")/.."
node_modules/.bin/esbuild cli-server/continuonet/entry.mjs --bundle --format=iife --global-name=ContinuoNet \
  --target=es2017 --charset=utf8 --outfile=cli-server/continuonet/core.js
