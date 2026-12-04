#!/usr/bin/env bash
set -eu
cp -R "$(dirname "$0")/../small-app-review/files/." .
git init -q -b main
git add -A
git -c user.name=eval -c user.email=eval@example.com commit -q -m "Fernleaf 1.4.0"
