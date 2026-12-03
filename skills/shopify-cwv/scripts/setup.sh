#!/usr/bin/env bash
# Install the measurement tools into a cache directory (not into the theme repo).
# Usage: setup.sh            -> prints the tools directory as the last line
# Env:   CWV_TOOLS           -> override the tools directory
set -euo pipefail

TOOLS="${CWV_TOOLS:-$HOME/.cache/shopify-cwv/tools}"
LIGHTHOUSE_VERSION="${CWV_LIGHTHOUSE_VERSION:-13}"
PUPPETEER_VERSION="${CWV_PUPPETEER_VERSION:-26}"

node -e '
const [maj, min] = process.versions.node.split(".").map(Number);
if (maj < 22 || (maj === 22 && min < 19)) {
  console.error("Node " + process.versions.node + " is too old. Lighthouse 13 needs Node 22.19 or later.");
  process.exit(1);
}' >&2

mkdir -p "$TOOLS"
if [ ! -x "$TOOLS/node_modules/.bin/lighthouse" ] || [ ! -d "$TOOLS/node_modules/puppeteer-core" ]; then
  echo "Installing lighthouse@$LIGHTHOUSE_VERSION and puppeteer-core@$PUPPETEER_VERSION into $TOOLS ..." >&2
  npm install --prefix "$TOOLS" --no-audit --no-fund --loglevel=error \
    "lighthouse@$LIGHTHOUSE_VERSION" "puppeteer-core@$PUPPETEER_VERSION" >&2
fi

echo "lighthouse $("$TOOLS/node_modules/.bin/lighthouse" --version)" >&2
echo "puppeteer-core $(node -p "require('$TOOLS/node_modules/puppeteer-core/package.json').version")" >&2
# Chrome must start. A missing Chrome is found here, not in the middle of the audit.
if ! (cd "$TOOLS" && node -e '
const p = require("puppeteer-core");
p.launch({ channel: process.env.CHROME_PATH ? undefined : "chrome", executablePath: process.env.CHROME_PATH || undefined, headless: true })
  .then(async (b) => { console.error("chrome " + (await b.version())); await b.close(); })
  .catch((e) => { console.error("Chrome did not start: " + e.message.split("\n")[0]); process.exit(1); });
') >&2; then
  echo "Install Google Chrome, or set CHROME_PATH to a Chrome or Chromium binary. Then run setup.sh again." >&2
  exit 1
fi

command -v git >/dev/null 2>&1 || echo "git NOT FOUND. The fix phase needs it." >&2
command -v jq >/dev/null 2>&1 || echo "jq NOT FOUND. It is optional: read the JSON files with node -e or the Read tool." >&2
if command -v shopify >/dev/null 2>&1; then
  echo "shopify cli $(shopify version 2>/dev/null | tail -1)" >&2
else
  echo "shopify cli NOT FOUND (install: npm i -g @shopify/cli). Static and live-URL measurement still work." >&2
fi
echo "$TOOLS"
