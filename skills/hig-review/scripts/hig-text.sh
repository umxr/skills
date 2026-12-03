#!/usr/bin/env bash
# Print the text of Apple HIG pages, one paragraph per line, to copy verbatim quotes from.
#
#   hig-text.sh <slug> [<slug>…]   the text of each page, under a "## <slug> <url>" line
#   hig-text.sh --slugs            every page slug, from the HIG's five index pages
#   hig-text.sh --self-test        check the text filter, with no network
#
# Exit 0: every page was printed. Exit 1: a page could not be fetched or read; it is
# named on stderr as "not fetched: <slug> (<reason>)" and the other pages are still
# printed. Exit 2: wrong usage, or curl or jq is missing.
set -u

data="https://developer.apple.com/tutorials/data/design/human-interface-guidelines"
site="https://developer.apple.com/design/human-interface-guidelines"

# Headings and paragraphs in document order. A link inside a paragraph is a
# reference node with no text of its own: the words the page shows are its
# overridingTitle, or else the title of its target in .references.
text_filter='
  .references as $r
  | .primaryContentSections // [] | ..
  | objects
  | if .type == "heading" then "# " + (.text // "")
    elif .type == "paragraph" then
      [ .inlineContent[]?
        | if .type == "reference" then (.overridingTitle // $r[.identifier].title // "")
          elif .type == "codeVoice" then (.code // "")
          else ([.. | objects | select(.type == "text") | .text] | join(""))
          end ] | join("")
    else empty end
  | select(length > 0)'

slug_filter='
  [ .references[] | .url? // empty
    | select(startswith("/design/human-interface-guidelines/"))
    | split("/") | last ] | unique | .[]'

for tool in curl jq; do
  command -v "$tool" >/dev/null 2>&1 || { echo "hig-text.sh needs $tool" >&2; exit 2; }
done

fetch() { curl -fsS --max-time 30 "$data/$1.json"; }

case "${1:-}" in
  "" | -h | --help)
    sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
    [ -n "${1:-}" ] && exit 0 || exit 2
    ;;
  --self-test)
    sample='{"references":{"doc://x/text-views":{"title":"Text views","url":"/design/human-interface-guidelines/text-views"}},
      "primaryContentSections":[{"content":[
        {"type":"heading","text":"Best practices"},
        {"type":"paragraph","inlineContent":[
          {"type":"strong","inlineContent":[{"type":"text","text":"Use a text field."}]},
          {"type":"text","text":" For more text, use "},
          {"type":"reference","identifier":"doc://x/text-views"},
          {"type":"text","text":" or "},{"type":"codeVoice","code":"TextEditor"},{"type":"text","text":", not a "},
          {"type":"reference","identifier":"doc://x/text-views","overridingTitle":"text view"},{"type":"text","text":"."}]}]}]}'
    want='# Best practices
Use a text field. For more text, use Text views or TextEditor, not a text view.'
    got="$(printf '%s' "$sample" | jq -r "$text_filter")"
    want_slugs='text-views'
    got_slugs="$(printf '%s' "$sample" | jq -r "$slug_filter")"
    if [ "$got" = "$want" ] && [ "$got_slugs" = "$want_slugs" ]; then echo "self-test: pass"; exit 0; fi
    echo "self-test: FAIL" >&2; printf 'got:\n%s\n%s\n' "$got" "$got_slugs" >&2; exit 1
    ;;
  --slugs)
    status=0; all=""
    for index in foundations patterns components inputs technologies; do
      found="$(fetch "$index" | jq -r "$slug_filter")" && [ -n "$found" ] \
        || { echo "not fetched: $index (index)" >&2; status=1; continue; }
      all="$all $found"
      # components lists eight category pages; each category lists its component pages.
      if [ "$index" = components ]; then
        for category in $found; do
          more="$(fetch "$category" | jq -r "$slug_filter")" && [ -n "$more" ] \
            || { echo "not fetched: $category (index)" >&2; status=1; continue; }
          all="$all $more"
        done
      fi
    done
    [ -n "$all" ] || exit 1
    printf '%s\n' $all | sort -u | grep -vx -e foundations -e patterns -e components -e inputs -e technologies
    exit "$status"
    ;;
  -*)
    echo "unknown option: $1" >&2; exit 2
    ;;
esac

status=0
for slug in "$@"; do
  if ! json="$(fetch "$slug" 2>&1)"; then
    echo "not fetched: $slug (${json##*curl: })" >&2; status=1; continue
  fi
  if ! text="$(printf '%s' "$json" | jq -r "$text_filter" 2>/dev/null)" || [ -z "$text" ]; then
    echo "not fetched: $slug (no readable text in the response)" >&2; status=1; continue
  fi
  printf '## %s %s/%s\n%s\n\n' "$slug" "$site" "$slug" "$text"
done
exit "$status"
