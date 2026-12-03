#!/usr/bin/env bash
# A small skills repo with a panel run that stopped after the three round 1
# reviews came in: the rubric is frozen, the tally and the edit are not done.
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q -b main
echo ".skill-panel/" >> .git/info/exclude
git add -A
git -c user.name=eval -c user.email=eval@example.com commit -q -m "Add csv-summary skill"
git checkout -q -b panel/csv-summary
short="$(git rev-parse --short HEAD)"
full="$(git rev-parse HEAD)"
find .skill-panel -type f | while read -r f; do
  sed -i.bak -e "s/__BASE_FULL__/$full/g" -e "s/__BASE__/$short/g" "$f" && rm -f "$f.bak"
done
