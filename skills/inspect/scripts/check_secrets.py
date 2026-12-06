#!/usr/bin/env python3
"""Check that written files don't leak any part of a secret found in the repo.

Usage:
    python3 check_secrets.py <repo-root> <file> [<file> ...]

Finds secret values in the repo: the detectors of inventory.py (credentials in
URLs and connection strings, hard-coded secret assignments, env-var fallbacks,
secret values in config files, generated values with no quotes in a Dockerfile,
a shell script or a Makefile, known key formats), the secret-named variables
of .env-style files (also .env files that git ignores), and the bodies of
private keys. Then it checks each given file for the whole value or any
8-character piece of it.
A piece counts only when it does not also occur in the repo outside the lines
that hold a secret, so a project name, hostname or variable name that merely
occurs inside a value isn't flagged. A copy of a value on another line (a
README, a test) is the secret again when the value looks generated: a letter
and a digit in 8 or more characters.
Not treated as secrets: local-dev credentials in a URL (localhost and compose
service hosts), a path, a key id, and a .env variable with the name of a setting
(`_REGION`).

Prints each hit as `file:line` plus which secret it came from, without the
value. Exit code 0 if clean, 1 if anything leaks, 2 if the check could not run
(a missing root or file). Standard library only.

Limits: it knows only the secrets its detectors find (none on a line of more
than 4000 characters), and it cannot see a piece shorter than 8 characters.
A secret that is a plain word (not generated, as above) passes when the repo
has it on another line. A secret of lower-case letters and digits with `/` in
it is a path. A connection string password is not known when it has a space at
its `=`, a `,` before its name, or a bracket, a quote, `<`, `,` or `&` in it.
A value with no quotes in a Dockerfile, a shell script or a Makefile is known
only when it has a letter and a digit in 8 or more characters.
A private key that is a list of strings, one for each line, is not known.
`clean` is a check passed, not proof.
"""
# After each edit of this file, run `evals/inspect-scripts/selftest.py` of the skills repo.

from __future__ import annotations

import posixpath
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # don't leave __pycache__ in the skill folder
sys.path.insert(0, str(Path(__file__).resolve().parent))
import inventory as inv  # noqa: E402

WINDOW = 8
MAX_FILES = 150_000
LOCAL_HOST = re.compile(r"@(localhost|127\.0\.0\.1|0\.0\.0\.0|db|postgres|mysql|redis)[:/]")
# The value is the text in the quotes, or the text up to a ` #` comment.
ENV_LINE = re.compile(r"""^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:(['"])(.*?)\2|(.*?))\s*(?:\s#.*)?$""")
# A variable of a .env file is a secret by its name; hosts, users and settings (inv.ENV_SETTING_NAME) are not.
ENV_SECRET_NAME = re.compile(
    r"(?i)(?:^|_)(SECRET|PASSWORD|PASSWD|PASS|PWD|TOKEN|KEY|APIKEY|CREDENTIALS?|PRIVATE|SALT|DSN)(?:_|$)")
KEY_FILE = re.compile(r"(^|/)(id_rsa|id_ed25519|[^/]*\.pem|[^/]*\.key)$")
KEY_BEGIN = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----")
KEY_PIECE = re.compile(r"[A-Za-z0-9+/=]{16,}")
# A line of a key body: one base64 run (with the quotes and `\n` of a string in code), or a PEM header.
KEY_LINE = re.compile(r"""[\s"'+,(]*(?:[A-Za-z0-9/=][A-Za-z0-9+/=]*|(?:Proc-Type|DEK-Info|Version|Comment): .*)?(?:\\n)?[\s"'+,)\\]*""")
# The rest of a BEGIN line. With the END on the line: the body, in base64 runs. With no END: the body
# so far and the end of a string that goes on (`\n" +`), or nothing. Other text only names the header.
KEY_INLINE = re.compile(r"(?:\\[nr]|[\sA-Za-z0-9+/=])*")
KEY_OPEN = re.compile(r"""((?:\\[nr]|[A-Za-z0-9+/=])*)["']?(?:\s*[+\\])?\s*""")
# A value that looks generated, not a plain word such as `postgres` or `password`.
GENERATED = re.compile(r"(?=.*[A-Za-z])(?=.*\d).{8,}", re.S)


def secret_values(root: Path, files: list[str]) -> list[tuple[str, int, str, str]]:
    """(file, line, label, value) for each secret value in the repo."""
    out = {}  # (file, line, value) -> label: one entry for a value that two detectors find
    fileset = set(files)
    for f in files:
        text = inv.read_text(root / f)
        if text is None:
            continue
        secret_file = bool(inv.SECRET_FILE_RE.search(f)) and not inv.SECRET_FILE_OK_RE.search(f)
        key_file = secret_file and bool(KEY_FILE.search(f))
        in_key = False
        for i, line in enumerate(text.splitlines(), 1):
            found = []
            # A private key: each base64 run of its body. The body is the lines of a
            # key file, the lines after a BEGIN line for as long as they look like a
            # key, or the rest of the BEGIN line (a JSON credential file has the key
            # on one line, with `\n` in it).
            begin = KEY_BEGIN.search(line)
            if begin:
                rest, end, _ = line[begin.end():].partition("-----END")
                m = (KEY_INLINE if end else KEY_OPEN).fullmatch(rest)
                body, in_key = m.group(0) if m else "", bool(m) and not end
            elif in_key or key_file:
                in_key = in_key and "-----END" not in line and len(line) <= inv.MAX_LINE and bool(KEY_LINE.fullmatch(line))
                body = line if (in_key or key_file) and not line.startswith("-----") else ""
            else:
                body = ""
            found += [("private key body", p) for p in KEY_PIECE.findall(re.sub(r"\\[nr]", " ", body))]
            for kind, value, matched in inv.line_secrets(f, line):
                if kind == "private key block" or (kind == "credentials in URL" and LOCAL_HOST.search(matched)):
                    continue
                found.append((kind, value))
            if secret_file:
                m = ENV_LINE.match(line)
                value = (m.group(3) or m.group(4) or "") if m else ""
                # Not a secret: a setting by its name, a URL, a text with a secret in it that a detector
                # found (a DSN of pairs: the password is the secret, the host and the user are not).
                if m and ENV_SECRET_NAME.search(m.group(1)) and not inv.ENV_SETTING_NAME.search(m.group(1)) \
                        and "://" not in value and not any(v != value and v in value for _, v in found):
                    found.append((m.group(1), value))
            for label, value in found:
                # Not a secret: a placeholder, a path, a file of the repo (from the root or from the folder of `f`).
                # A run of a key body can hold `xxx` by chance: it is no placeholder.
                if len(value) >= 6 and (label == "private key body" or not (inv.PLACEHOLDER_RE.search(value) or fileset & {
                        value.lstrip("./"), posixpath.normpath(posixpath.join(posixpath.dirname(f), value))})):
                    out.setdefault((f, i, value), label)
    return [(f, i, label, value) for (f, i, value), label in sorted(out.items())]


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    root = Path(sys.argv[1])
    targets = [Path(p) for p in sys.argv[2:]]
    missing = ([] if root.is_dir() else [f"not a directory: {root}"]) + \
              [f"missing: {t}" for t in targets if not t.is_file()]
    if missing:
        print("check_secrets could not run — " + "; ".join(missing), file=sys.stderr)
        return 2
    files, truncated, _ = inv.list_files(root, MAX_FILES)
    # A .env that git ignores is not in the list, but an agent can read it all the same.
    ignored = inv.run_git(root, "ls-files", "-oi", "--exclude-standard", "-z") or ""
    listed = set(files)
    files += [f for f in ignored.split("\0") if f and f not in listed
              and inv.SECRET_FILE_RE.search(f) and not inv.SECRET_FILE_OK_RE.search(f)
              and not any(p in inv.IGNORED_DIRS for p in f.split("/")[:-1])]
    target_rel = {str(t.resolve().relative_to(root.resolve())) for t in targets
                  if t.resolve().is_relative_to(root.resolve())}
    # The inspection's own outputs (wherever they are) are never evidence of
    # what's in the codebase.
    files = [f for f in files if f not in target_rel
             and f.rsplit("/", 1)[-1] not in ("CONTEXT.md", "CODEBASE_REPORT.md")]
    secrets = secret_values(root, files)

    # The repo outside the lines that hold a secret, to tell the pieces that
    # belong to a secret from the ones that occur anyway (project names, hosts).
    secret_lines = {(f, i) for f, i, _, _ in secrets}
    corpus = "\n".join(line for f in files
                       for i, line in enumerate((inv.read_text(root / f) or "").splitlines(), 1)
                       if (f, i) not in secret_lines)

    hits = 0
    for t in targets:
        text = t.read_text(errors="replace")
        for f, i, label, value in secrets:
            frags = {value} | {value[k:k + WINDOW] for k in range(len(value) - WINDOW + 1)}
            outside = None  # the corpus without this value, made only when it is needed
            for frag in sorted(frags, key=lambda x: (-len(x), x)):
                if frag not in text:
                    continue
                if frag in corpus:
                    # A copy of a generated value on a line that no detector saw (a README, a test,
                    # a `${VAR:-default}`) is the secret again, not a text that occurs anyway.
                    if not GENERATED.fullmatch(value):
                        continue
                    outside = corpus.replace(value, "\n") if outside is None else outside
                    if frag in outside:
                        continue
                ln = next(n for n, l in enumerate(text.splitlines(), 1) if frag in l)
                kind = "the full value" if frag == value else f"a {len(frag)}-char piece"
                print(f"LEAK {t}:{ln} — {kind} of {label} from {f}:{i}")
                hits += 1
                break
    if truncated:
        print(f"WARNING: the repo has more than {MAX_FILES} files; secrets in the files after that are not known")
    if not hits:
        print(f"clean: {len(targets)} file(s) checked against {len(secrets)} secret value(s) found in the repo "
              f"(whole values and pieces of {WINDOW}+ characters)")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
