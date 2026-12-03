#!/usr/bin/env bash
# A small skills repo with one skill and no panel run yet.
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q -b main
git add -A
git -c user.name=eval -c user.email=eval@example.com commit -q -m "Add csv-summary skill"
