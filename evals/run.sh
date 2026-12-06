#!/usr/bin/env bash
# Run a skill's eval suite with `claude plugin eval`.
#
#   evals/run.sh <skill-name> [extra claude plugin eval options…]
#   evals/run.sh inspect --case python-service-focused --runs 1
#
# Eval cases live in evals/<skill-name>/, outside the skill folder, so people
# who install a skill get only the skill. `claude plugin eval` looks for cases
# in <skill>/evals/ and refuses a link that points outside the skill, so this
# copies the skill and its cases into a temporary folder, runs there, and
# removes the copy afterwards, even if the run fails or is interrupted. The
# skill folder is never written to. Results go to
# evals/results/<skill-name>/<timestamp>/ (git-ignored).
#
# The copy is a new folder each time, so `claude plugin eval` asks you to
# trust it on each run; pass --trust-plugin where nobody can answer.
#
# These are real, billed model runs (with and without the skill), and each
# case's scaffold script copies its fixture repo into the run's workspace.
#
# Exit code: that of `claude plugin eval` when it is not 0; 1 when a run ended
# with an error or no run was recorded (the CLI can exit 0 then); else 0.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
name="${1:?usage: evals/run.sh <skill-name> [claude plugin eval options…]}"
shift

skill="$repo/skills/$name"
cases="$repo/evals/$name"

[ -d "$skill" ] || { echo "no skill at skills/$name" >&2; exit 1; }
[ -d "$cases" ] || { echo "no eval cases at evals/$name" >&2; exit 1; }
[ -e "$skill/evals" ] && { echo "skills/$name/evals exists; eval cases belong in evals/$name" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cp -R "$skill" "$tmp/$name"
cp -R "$cases" "$tmp/$name/evals"

out="$repo/evals/results/$name/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"

cd "$tmp/$name"
status=0
claude plugin eval . --scaffold --allow-tools Write,Edit,Bash,Agent,WebFetch,SendMessage \
  --output-dir "$out" --report "$out/report.html" --no-publish "$@" || status=$?
[ "$status" -eq 0 ] || exit "$status"

python3 - "$out/aggregate-result.json" <<'PY'
import json, sys

try:
    result = json.load(open(sys.argv[1]))
except (OSError, ValueError) as e:
    sys.exit(f"evals/run.sh: no usable result file: {e}")
runs = [(case["name"], arm, run)
        for case in result.get("cases", [])
        for arm, arm_runs in case.get("arms", {}).items()
        for run in arm_runs]
failed = [(name, arm, run["error"]) for name, arm, run in runs if run.get("error")]
if not runs:
    sys.exit("evals/run.sh: the result file records no run")
if failed:
    for name, arm, error in failed:
        print(f"evals/run.sh: {name} ({arm}): {error}", file=sys.stderr)
    sys.exit(f"evals/run.sh: {len(failed)} of {len(runs)} runs ended with an error; the scores are not valid")
PY
