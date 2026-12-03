#!/usr/bin/env bash
# The only way an agent pushes theme files to the store.
# It refuses the live theme and every theme that this skill did not make.
#
# Usage: safe-push.sh <store> <theme_id> <project_dir> <file> [<file> ...]
#   <file> is a path inside the theme (for example sections/header.liquid).
# It pushes with --nodelete and --only, so no other file on the copy changes.
# JSON data files (templates/*.json, sections/*.json, config/settings_data.json) are refused
# unless CWV_PUSH_DATA=1 is set: the repo copy of these files is often older than the store.
set -euo pipefail

if [ "$#" -lt 4 ]; then echo "Usage: safe-push.sh <store> <theme_id> <project_dir> <file>..." >&2; exit 2; fi
STORE="$1"; THEME="$2"; DIR="$3"; shift 3
case "$THEME" in ''|*[!0-9]*) echo "REFUSED: the theme id must be a number, not a name or a role." >&2; exit 3;; esac

# A Theme Access token can be in the user's secrets file (CWV_SECRETS=<path>). Only that one key is read.
if [ -z "${SHOPIFY_CLI_THEME_TOKEN:-}" ] && [ -n "${CWV_SECRETS:-}" ] && [ -f "$CWV_SECRETS" ]; then
  TOKEN="$(grep -E '^[[:space:]]*(export[[:space:]]+)?SHOPIFY_CLI_THEME_TOKEN=' "$CWV_SECRETS" | tail -1 | cut -d= -f2- | sed -e 's/[[:space:]]*$//' -e 's/^[[:space:]]*//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/" || true)"
  if [ -n "$TOKEN" ]; then export SHOPIFY_CLI_THEME_TOKEN="$TOKEN"; fi
fi

# Flags can also come from the environment. Remove the dangerous ones (the same list as cli.sh).
unset SHOPIFY_FLAG_LIVE SHOPIFY_FLAG_ALLOW_LIVE SHOPIFY_FLAG_PUBLISH SHOPIFY_FLAG_THEME_ID SHOPIFY_FLAG_ENVIRONMENT SHOPIFY_FLAG_FORCE_PUBLISH 2>/dev/null || true

LIST="$(shopify theme list --store "$STORE" --json 2>/dev/null)" || { echo "Cannot list themes for $STORE (not logged in, or no access)." >&2; exit 4; }
HERE="$(cd "$(dirname "$0")" && pwd)"
# cli-json.mjs reads every JSON shape the CLI has used (array, {themes}, {environments}, event lines).
THEMES="$(printf '%s' "$LIST" | node "$HERE/cli-json.mjs" themes)" || { echo "REFUSED: cannot read the theme list of $STORE, so the target cannot be checked." >&2; exit 4; }
INFO="$(printf '%s' "$THEMES" | node -e '
let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const t = JSON.parse(s).find((x) => String(x.id) === process.argv[1]);
  console.log(t ? `${t.role}\t${t.name}` : "missing");
});' "$THEME")"
ROLE="${INFO%%$'\t'*}"; NAME="${INFO#*$'\t'}"

if [ "$INFO" = "missing" ]; then echo "REFUSED: theme $THEME is not on $STORE." >&2; exit 3; fi
if [ "$ROLE" = "live" ] || [ "$ROLE" = "main" ]; then echo "REFUSED: theme $THEME ($NAME) is the LIVE theme. This skill never pushes to live." >&2; exit 3; fi
case "$NAME" in cwv-*) ;; *) echo "REFUSED: theme $THEME is named \"$NAME\". This skill pushes only to copies it made (name starts with cwv-)." >&2; exit 3;; esac

ONLY=()
for f in "$@"; do
  case "$f" in
    templates/*.json|sections/*.json|config/settings_data.json)
      if [ "${CWV_PUSH_DATA:-0}" != "1" ]; then echo "REFUSED: $f is theme data (merchant content). Pull it from the copy, edit it, then push with CWV_PUSH_DATA=1. See references/measurement.md." >&2; exit 3; fi;;
  esac
  # A file that a task deleted cannot be pushed, and --nodelete keeps it on the copy.
  # That is harmless when nothing renders it. Skip it and push the others.
  if [ ! -f "$DIR/$f" ]; then echo "skipped: $f is deleted in the repo; it stays on the theme copy (it has no effect when nothing renders it)" >&2; continue; fi
  ONLY+=(--only "$f")
done

if [ "${#ONLY[@]}" -eq 0 ]; then echo "Nothing to push: every named file is deleted in the repo." >&2; exit 0; fi
echo "Pushing $((${#ONLY[@]} / 2)) file(s) to \"$NAME\" ($THEME, role $ROLE) on $STORE" >&2
shopify theme push --store "$STORE" --theme "$THEME" --path "$DIR" --nodelete "${ONLY[@]}" --json
