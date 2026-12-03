#!/usr/bin/env bash
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q -b main
echo ".cwv/" >> .git/info/exclude
git add -A
git -c user.name=eval -c user.email=eval@example.com commit -q -m "Brightleaf theme 3.2.0"
# The earlier audit recorded the commit it started from.
sed -i.bak "s/__BASE__/$(git rev-parse --short HEAD)/" .cwv/preflight.md && rm -f .cwv/preflight.md.bak
