#!/usr/bin/env bash
# The only way an agent calls the Shopify CLI (except safe-push.sh, which pushes).
# It adds a Theme Access token from the user's secrets file when there is one, and it
# refuses every command that can change the live theme or remove a theme.
#
# Usage: [CWV_SECRETS=<file>] cli.sh theme list --store <store> --json
#        cli.sh theme duplicate|pull|check|profile|info ...
# Write flags in the long form with a space: --theme 123 (not -t123).
set -euo pipefail
if [ "$#" -lt 1 ]; then echo "Usage: cli.sh <shopify arguments>" >&2; exit 2; fi
refuse() { echo "REFUSED: $1" >&2; exit 3; }

# Flags can also come from the environment (SHOPIFY_FLAG_LIVE=1 ...). Remove the dangerous ones.
unset SHOPIFY_FLAG_LIVE SHOPIFY_FLAG_ALLOW_LIVE SHOPIFY_FLAG_PUBLISH SHOPIFY_FLAG_THEME_ID SHOPIFY_FLAG_ENVIRONMENT SHOPIFY_FLAG_FORCE_PUBLISH 2>/dev/null || true

LIVE=0; THEME=0; DEV=0; UNPUB=0; ENVF=0
for a in "$@"; do
  case "$a" in
    --live|--live=*|--allow-live|--allow-live=*|--publish|--publish=*) LIVE=1;;
    --theme|--theme=*) THEME=1;;
    --development|--development=*) DEV=1;;
    --unpublished|--unpublished=*) UNPUB=1;;
    --environment|--environment=*) ENVF=1;;
    --*) ;;
    -?*)
      # Short flags, also when joined (-la) or with a value (-t123).
      case "$a" in -*l*|-*a*|-*p*) [ "${1:-}" = "theme" ] && case "${2:-}" in push|pull|publish|delete|duplicate|list|info|rename) LIVE=1;; esac;; esac
      case "$a" in -*t*) THEME=1;; esac; case "$a" in -*d*) DEV=1;; esac; case "$a" in -*u*) UNPUB=1;; esac; case "$a" in -*e*) ENVF=1;; esac;;
  esac
done
[ "$LIVE" = 1 ] && refuse "flags that touch or publish the live theme are not allowed (--live, --allow-live, --publish, -l, -a, -p)."

if [ "${1:-}" = "theme" ]; then
  case "${2:-}" in
    publish|delete|rename) refuse "'shopify theme $2' is not allowed. The user publishes and deletes themes.";;
    dev|console|open|share|init|package) refuse "'shopify theme $2' is interactive or makes a theme. It is not used by this skill.";;
    push)
      # Pushes go through safe-push.sh. The one exception is a development theme
      # (the fallback when the store has no free theme slot): it is never the live theme.
      [ "$DEV" = 1 ] || refuse "use scripts/safe-push.sh to push to a cwv-* theme copy."
      if [ "$THEME" = 1 ] || [ "$UNPUB" = 1 ] || [ "$ENVF" = 1 ]; then refuse "use only --development (and --development-context) with this push: no --theme, --unpublished or --environment."; fi;;
    pull)
      [ "$THEME" = 1 ] || [ "$DEV" = 1 ] || refuse "name the theme to pull with --theme <id> (the live theme id is allowed here: a pull only reads).";;
  esac
fi

# Read only the token line. The file is never run as shell code.
if [ -z "${SHOPIFY_CLI_THEME_TOKEN:-}" ] && [ -n "${CWV_SECRETS:-}" ] && [ -f "$CWV_SECRETS" ]; then
  TOKEN="$(grep -E '^[[:space:]]*(export[[:space:]]+)?SHOPIFY_CLI_THEME_TOKEN=' "$CWV_SECRETS" | tail -1 | cut -d= -f2- | sed -e 's/[[:space:]]*$//' -e 's/^[[:space:]]*//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/" || true)"
  if [ -n "$TOKEN" ]; then export SHOPIFY_CLI_THEME_TOKEN="$TOKEN"; fi
fi
exec shopify "$@"
