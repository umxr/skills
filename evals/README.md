# Evals

Test cases for the skills in `skills/`, kept here rather than inside each skill folder so that installing a skill copies only the skill: no fixture repos, no graders for the model to find, and none of the fake credentials some fixtures plant on purpose.

```
evals/<skill-name>/<case-name>/
  prompt.md        # run settings, then the user's prompt
  case.yaml        # what a good result looks like
  graders/         # one assertion per file
  files/           # the fixture repo the case runs against
  place-files.sh   # copies files/ into the run's workspace
```

The layout is the one `claude plugin eval` reads.

One folder is not a set of cases: `evals/inspect-scripts/selftest.py` tests the two scripts of `inspect` on mock repos (no model run, no cost). Run `python3 evals/inspect-scripts/selftest.py` after each edit of a script.

## Running them

```sh
evals/run.sh inspect                                   # every case, with and without the skill
evals/run.sh inspect --case python-service-focused --runs 1
```

`run.sh` copies the skill and `evals/<skill-name>/` into a temporary folder, with the cases as the skill's `evals/` (`claude plugin eval` only looks there, and it refuses a link that points outside the skill), and removes the copy afterwards. The skill folder is not written to. It grants the gated tools the cases use (`Write`, `Edit`, `Bash`, `Agent`, `WebFetch`, `SendMessage`) and writes `aggregate-result.json` and `report.html` to `evals/results/<skill-name>/<timestamp>/`, which git ignores. Extra arguments go straight to `claude plugin eval`. These are real, billed model runs.

The copy is a new folder each time, so `claude plugin eval` asks you to trust it on each run. Pass `--trust-plugin` where nobody can answer the question.

`run.sh` exits with a code that is not 0 when a run ended with an error, also when `claude plugin eval` itself exits 0. Scores from such a result are not valid.

## Fixtures

Some fixture repos contain production-looking secrets (a committed `.env`, hard-coded keys). They are fake and exist to test that a skill masks them. Don't "fix" them.
