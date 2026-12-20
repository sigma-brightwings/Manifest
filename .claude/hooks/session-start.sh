#!/bin/bash
# session-start.sh — get a Claude Code cloud session ready to run the suites.
#
# Only in the cloud. On the Crawler the working copy is Astra's own and is
# not to be touched by a hook; there the suites already have what they need.
#
# Synchronous on purpose: a session that starts before node_modules and the
# unpacked working copies exist would run `npm test` and report a red tree
# that is only a half-finished install.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}"

# npm ci, as CI does, and not npm install. The lockfile is written by the
# npm that ships with Node 24 (the Crawler's and CI's); the cloud image's
# older npm rewrites it on install, dropping the `libc` fields, and leaves
# a modified package-lock.json in a tree nobody asked to change. ci installs
# exactly what the lockfile says and never writes it. Its one cost, wiping
# node_modules first, only lands when the hash check below has already
# decided a reinstall is due.
#
# ELECTRON_SKIP_BINARY_DOWNLOAD: no suite starts Electron (packed.test.js
# reads electron/packed.js as plain node), and the binary is ~100 MB from
# GitHub's release host, which a limited cloud network may refuse outright.
# Packaging a build is the Crawler's and CI's job, not a cloud session's.
#
# The hash file lives inside node_modules so it disappears with the
# packages: an environment that keeps the checkout but starts a fresh
# container must not be told the install is already done.
hashes=node_modules/.session-start.sha256
if ! sha256sum --check --status "$hashes" 2>/dev/null; then
  rm -f "$hashes"
  ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --no-audit --no-fund
  sha256sum .claude/hooks/session-start.sh package.json package-lock.json > "$hashes" || rm -f "$hashes"
fi

# The .glb art and src/ports/*.js are tracked as .gz (tools/pack.cjs). The
# suites read the .gz directly, but glb2hulls and the other tools want the
# plain working copies. `unpack` only writes files that are missing, so it
# is cheap to run every time and never overwrites work in progress.
node tools/pack.cjs unpack
