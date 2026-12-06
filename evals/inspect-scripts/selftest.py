#!/usr/bin/env python3
"""Self-test for inventory.py and check_secrets.py. Run it after each edit of a script.

Usage:
    python3 evals/inspect-scripts/selftest.py [python-binary]

It is here, not in the skill folder, so that an installed skill holds only the
skill. `evals/run.sh` does not link this folder.

It makes mock repos in a temporary folder, runs the two scripts on them with the
given Python (default: this one) and removes the folder. No network. It needs
`git`. Prints one line for each check; exit code 1 when a check fails.
"""
import atexit, json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path
REPO = Path(__file__).resolve().parent.parent.parent
SK = REPO / "skills/inspect/scripts"  # the two scripts under test
FIXTURES = REPO / "evals/inspect"  # the eval fixtures
PY = sys.argv[1] if len(sys.argv) > 1 else sys.executable
ENV = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
M = Path(tempfile.mkdtemp(prefix="inspect-selftest-"))
atexit.register(shutil.rmtree, M, ignore_errors=True)  # also after a crash
fails = []

def repo(name, files, git=True):
    d = M / name
    for rel, body in files.items():
        (d / rel).parent.mkdir(parents=True, exist_ok=True)
        (d / rel).write_text(body)
    if git:
        subprocess.run(["git", "init", "-q", str(d)], check=True)
    return d

def inv(d, *a):
    r = subprocess.run([PY, str(SK / "inventory.py"), str(d), *a], capture_output=True, text=True, env=ENV)
    return r.returncode, r.stdout, r.stderr

def chk(d, *targets, cwd=None):
    r = subprocess.run([PY, str(SK / "check_secrets.py"), str(d), *map(str, targets)], capture_output=True, text=True, env=ENV, cwd=cwd)
    return r.returncode, r.stdout + r.stderr

def ok(name, cond, detail=""):
    print(("ok   " if cond else "FAIL ") + name + ("" if cond else f"\n     {detail[:600]}"))
    if not cond: fails.append(name)

def out(name, text):
    p = M / "_out" / name
    p.parent.mkdir(parents=True, exist_ok=True); p.write_text(text); return p

PW = "Zq9vTTr4mXw2LpK8"
LIVE = "sk_live_" + "4eC39HqLyjWDarjtT1zdp7dc"

# ---- check_secrets
d = repo("dup", {".env": f"DB_PASSWORD={PW}\nDB_HOST=orders-prod-db.c9x.eu-west-1.rds.amazonaws.com\nDB_USER=orders_admin\nNODE_ENV=production\nSTRIPE_KEY={LIVE}\n",
                 "docker-compose.yml": f"services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: {PW}\n",
                 "src/app.py": 'import os\nSIGNING_TOKEN = os.environ.get("SIGNING_TOKEN", "live_9f8e7d6c5b4a")\nSECRET_KEY = "django-insecure-k3y9x8w7v6"\nprint("orders service")\n'})
rc, o = chk(d, out("dup-full.md", f"The password is {PW}.\n"))
ok("value in two repo files is flagged", rc == 1 and "full value" in o, o)
rc, o = chk(d, out("dup-prefix.md", f"The password starts with `{PW[:8]}`.\n"))
ok("8-char prefix is flagged", rc == 1, o)
rc, o = chk(d, out("dup-ok.md", "`DB_PASSWORD` in `.env:1` and `SIGNING_TOKEN` (fallback in `src/app.py:2`) are committed. Host orders-prod-db.c9x.eu-west-1.rds.amazonaws.com, user orders_admin, NODE_ENV=production. `SECRET_KEY` and `STRIPE_KEY` are hard-coded (masked).\n"))
ok("names, host, user and settings are not flagged", rc == 0 and "clean" in o, o)
rc, o = chk(d, out("dup-django.md", "SECRET_KEY is django-insecure-k3y9x8w7v6\n"))
ok("prefixed name SECRET_KEY value is flagged", rc == 1, o)
rc, o = chk(d, out("dup-fallback.md", "fallback live_9f8e7d6c5b4a\n"))
ok("env fallback value is flagged", rc == 1, o)
rc, o = chk(d, out("dup-live.md", f"key {LIVE[:14]}\n"))
ok("key-format prefix is flagged", rc == 1, o)
rc, o = chk(d, M / "_out" / "does-not-exist.md")
ok("missing target is exit 2, not clean", rc == 2 and "clean" not in o, o)
rc, o = chk(M / "no-such-root", out("x.md", "x\n"))
ok("missing root is exit 2", rc == 2 and "clean" not in o, o)

d = repo("yaml", {"docker-compose.yml": "services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: Sup3rProdPassw0rd99\n      POSTGRES_USER: app\n",
                  "config/application.properties": "spring.datasource.password=Pr0pertiesPw77\naws.key=AKIA" + "ABCDEFGHIJKLMNOP\n",
                  "src/a.js": 'const password = "s3cr3t!";\n'})
rc, o = chk(d, out("yaml.md", "pw Sup3rProdPassw0rd99\n"))
ok("unquoted YAML value is flagged", rc == 1, o)
rc, o = chk(d, out("prop.md", "pw Pr0pertiesPw77\n"))
ok(".properties value is flagged", rc == 1, o)
rc, o = chk(d, out("short.md", 'the password is s3cr3t! here\n'))
ok("7-char quoted secret is flagged", rc == 1, o)
rc, o, _ = inv(d)
ok("inventory lists secrets in .properties and compose", "application.properties:1" in o and "application.properties:2" in o and "docker-compose.yml:4" in o, o[-700:])
ok("inventory prints no character of a value", "AKIA" not in o and "Sup3r" not in o and "masked" not in o, o[-700:])

BODY = ["MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj", "MzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDuictGeurT8jNbvJZHtCSuYEvu"]
d = repo("pem", {"deploy/server.key": "-----BEGIN RSA PRIVATE KEY-----\n" + "\n".join(BODY) + "\n-----END RSA PRIVATE KEY-----\n",
                 "credentials.json": json.dumps({"type": "service_account", "project_id": "my-proj", "private_key_id": "0123456789abcdef0123456789abcdef01234567",
                                                 "private_key": "-----BEGIN PRIVATE KEY-----\n" + "\n".join(BODY[::-1]) + "\n-----END PRIVATE KEY-----\n", "token_uri": "https://oauth2.googleapis.com/token"}, indent=2) + "\n",
                 "src/k.py": 'KEY = """-----BEGIN EC PRIVATE KEY-----\nQUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODkw\n-----END EC PRIVATE KEY-----"""\n'})
rc, o = chk(d, out("pem.md", "key body MzEfYyjiWA4R4/M2bS1GB4t7 ...\n"))
ok("PEM body piece is flagged", rc == 1, o)
rc, o = chk(d, out("json.md", "id 0123456789abcdef0123\n"))
ok("private_key_id of credentials.json is flagged", rc == 1, o)
rc, o = chk(d, out("embedded.md", "QUJDREVGR0hJSktMTU5P\n"))
ok("key embedded in code is flagged", rc == 1, o)
rc, o = chk(d, out("pemok.md", "`deploy/server.key` is a committed RSA private key; project my-proj; token_uri https://oauth2.googleapis.com/token\n"))
ok("describing the key file is clean", rc == 0, o)

d = repo("ignored", {".gitignore": ".env\n", ".env": f"STRIPE_SECRET_KEY={LIVE}\n", "a.py": "x = 1\n"})
rc, o = chk(d, out("ign.md", f"key {LIVE}\n"))
ok("secret in a git-ignored .env is flagged", rc == 1, o)

d = repo("nogit", {".env": f"API_TOKEN={PW}\n", "main.py": "print(1)\n", "pyproject.toml": '[project]\nname = "nogit"\nversion = "1.0"\n'}, git=False)
rc, o, _ = inv(d)
ok("root in an ignored folder of an outer repo: files are listed", "3 (filesystem walk)" in o and "not a git repository" in o, o[:500])
rc, o = chk(d, out("nogit.md", f"token {PW}\n"))
ok("root in an ignored folder: leak is flagged", rc == 1, o)

d = repo("fixture-clean", {})
for case in ("ts-monorepo-onboarding", "python-service-focused", "polyglot-workspace-map"):
    if (FIXTURES / case / "files").is_dir():
        rc, o = chk(FIXTURES / case / "files", out("clean.md", "# Notes\n\nNothing here.\n"))
        ok(f"fixture {case}: clean file is clean", rc == 0, o)

# ---- inventory
d = repo("badjson", {"package.json": '{"name":"root","private":true,"workspaces":"packages/*"}', "turbo.json": "[1,2]",
                     "packages/a/package.json": '{"name":"a","scripts":["a"],"dependencies":["x"]}',
                     "packages/b/package.json": '{"name": "b", broken', "packages/c/Cargo.toml": "[package\nname=", "lerna.json": '"x"', "rush.json": '{"projects": "x"}'})
rc, o, e = inv(d)
ok("malformed manifests do not stop the run", rc == 0 and "## Packages" in o, e[-400:])
ok("unparsed manifests are named in Warnings", "## Warnings" in o and "packages/b/package.json" in o and "packages/c/Cargo.toml" in o, o[:600])

for style, body in {"zero-indent": "packages:\n- 'apps/*'\n- packages/*\n", "flow": "packages: ['apps/*', \"packages/*\"]\n", "comment": "packages: # workspaces\n  - apps/*\n  - packages/*\n"}.items():
    d = repo("yaml-" + style, {"pnpm-workspace.yaml": body, "package.json": '{"name":"r"}', "apps/web/package.json": '{"name":"web"}', "packages/ui/package.json": '{"name":"ui"}'})
    rc, o, _ = inv(d)
    ok(f"pnpm-workspace.yaml {style} list: 2 members", "→ 2 members" in o and "monorepo (declared workspaces)" in o, o[:900])

d = repo("starstar", {"pnpm-workspace.yaml": "packages:\n  - 'packages/**'\n  - 'tools/*'\n", "package.json": '{"name":"r"}',
                      "packages/a/package.json": '{"name":"a"}', "packages/a/src/x/i.ts": "", "packages/a/src/y/i.ts": "", "tools/empty/readme.txt": "x"})
rc, o, _ = inv(d)
ok("`**` pattern gives no false 'no manifest' lines", "member `packages/a/src" not in o and "`tools/empty` has no node manifest" in o, o[:1200])

d = repo("gowork", {"go.work": "go 1.22\nuse (\n\t./svc\n\t./.tools\n\t../shared\n)\n", "svc/go.mod": "module ex/svc\n", ".tools/go.mod": "module ex/tools\n", "svc/main.go": "package main\n"})
rc, o, _ = inv(d)
ok("go.work: ./.tools and ../ paths give no false problem", "Workspace problems" not in o and "→ 2 members" in o, o[:1200])

d = repo("dual", {"package.json": '{"name":"r","workspaces":["crates/*","apps/*"]}', "Cargo.toml": '[workspace]\nmembers = ["crates/*"]\n',
                  "crates/core/Cargo.toml": '[package]\nname = "core-rs"\nversion = "0.1.0"\n', "crates/core/package.json": '{"name":"@org/core","version":"1.0.0"}',
                  "crates/util/Cargo.toml": '[package]\nname = "util-rs"\nversion = "0.1.0"\n[dependencies]\ncore-rs = { path = "../core" }\n',
                  "apps/web/package.json": '{"name":"web","dependencies":{"@org/core":"workspace:*"}}'})
rc, o, _ = inv(d)
decl = re.findall(r'^  (n\d+)\[', o, re.M)
ok("two ecosystems in one folder: node workspace has 2 members", "npm/yarn/bun workspaces** (`package.json`): patterns ['crates/*', 'apps/*'] → 2 members" in o, o[:1500])
ok("two ecosystems in one folder: Mermaid node ids are unique", len(decl) == len(set(decl)) and len(decl) == 4, o)

d = repo("mismatch", {"package.json": '{"name":"r","workspaces":["packages/*"]}', "packages/a/package.json": '{"name":"@org/a","version":"1.0.0","dependencies":{"@org/b":"^1.0.0"}}',
                      "packages/b/package.json": '{"name":"@org/b","version":"2.0.0"}'})
rc, o, _ = inv(d)
ok("internal version mismatch is reported", "Internal version mismatches" in o and "@org/a wants @org/b@^1.0.0" in o, o)

COMPOSE = "services:\n  gateway:\n    build:\n      context: services/gateway\n  relay:\n    build:\n      context: .\n      args:\n        A: b\n      dockerfile: deploy/relay.Dockerfile\n  flow:\n    build: { dockerfile: Dockerfile.dev, context: ./svc }\n  out:\n    build:\n      context: ../elsewhere\n"
d = repo("compose", {"docker-compose.yml": COMPOSE, "services/gateway/main.go": "package main\n", "deploy/other.Dockerfile": "FROM scratch\n", "svc/Dockerfile.dev": "FROM scratch\n"})
rc, o, _ = inv(d)
ok("compose: missing default Dockerfile is flagged, with a later dockerfile: key present", "no Dockerfile at `services/gateway/Dockerfile`" in o, o[-900:])
ok("compose: missing named dockerfile is flagged", "no Dockerfile at `deploy/relay.Dockerfile`" in o, o[-900:])
ok("compose: flow style with dockerfile first, and ../ context, give no false flag", "at `svc/" not in o and "elsewhere" not in o, o[-900:])

d = repo("todo", {"a.py": '# TODO remove token ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789\nx = 1\n', "requirements.txt": "git+https://user:tok3nvalue99@github.com/x/y.git\nflask==3.0\n"})
j = M / "_out" / "todo.json"
rc, o, _ = inv(d, "--json", str(j))
ok("no secret character in the summary or the JSON", "ghp_ab" not in o and "ghp_ab" not in j.read_text() and "tok3nvalue99" not in j.read_text(), "")


# ==== round 1
AWS = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYzz9KEY"
d = repo("r1-names", {"docker-compose.yml": f"services:\n  app:\n    environment:\n      AWS_SECRET_ACCESS_KEY: {AWS}\n      GITLAB_TOKEN: glxx-9f8e7d6c5b4a3210\n      authToken: camelTok3n99zz\n      - \"SESSION_PASSWORD=Qw8dkk29sLpp\"\n",
                      "settings.py": 'aws_secret_access_key = "Zx' + AWS[2:] + '"\nSHORT_PASS = "s3cr3t!"\nDB_PASSWORD = "Tr0ub4dor$Horse9xx"\nbypass = "abcdefgh1234"\ntoken_url = "https://x.example.org/t"\nPASSWORD = "$DB_PASSWORD"\nTPL = {"password": "{password}"}\n',
                      ".env": "REDIS_URL=redis://:RedisAuthPass_7711@orders-redis.internal:6379/0\nAUTH_SALT=mysalt77xx # used for password hashing\nSIGN_KEY=\"abc123def456\" # the signing key value\n"})
rc, o, _ = inv(d)
ok("inventory: AWS_SECRET_ACCESS_KEY, bare TOKEN, PASS, $ in value are leads", all(x in o for x in ("docker-compose.yml:4", "docker-compose.yml:5", "docker-compose.yml:6", "settings.py:1", "settings.py:2", "settings.py:3")), o[-900:])
ok("inventory: bypass, token_url, $VAR and {placeholder} are not leads", not any(x in o for x in ("settings.py:4", "settings.py:5", "settings.py:6", "settings.py:7")), o[-900:])
for nm, body in {"aws-yaml": AWS, "aws-py": "Zx" + AWS[2:], "bare-token": "glxx-9f8e7d6c5b4a3210", "short-pass": "the pass is s3cr3t! ok", "dollar": "Tr0ub4dor$Horse9xx", "redis-empty-user": "RedisAuthPass_7711", "compose-list": "Qw8dkk29sLpp"}.items():
    rc, o = chk(d, out(f"r1-{nm}.md", f"value {body}\n"))
    ok(f"leak check: {nm} value is flagged", rc == 1, o)
rc, o = chk(d, out("r1-comment.md", "AUTH_SALT is used for password hashing. SIGN_KEY holds the signing key value. Host orders-redis.internal:6379.\n"))
ok("leak check: an inline .env comment is not a secret", rc == 0, o)
rc, o = chk(d, out("r1-salt.md", "salt mysalt77xx\n"))
ok("leak check: the .env value before a comment is flagged", rc == 1, o)

d = repo("r1-undetected", {".env": f"DB_PASSWORD={PW}\n", "docker-compose.yml": f"services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: ${{DB_PASSWORD:-{PW}}}\n",
                           "README.md": f"Log in to the staging DB with harbor_admin / {PW}\n", "tests/test_login.py": f'client.login("admin", "{PW}")\n', "docs/run.sh": f"# pw {PW}\n"})
rc, o = chk(d, out("r1-und-full.md", f"The password is {PW}.\n"))
ok("leak check: a value that is also on lines no detector sees is flagged", rc == 1 and "full value" in o, o)
rc, o = chk(d, out("r1-und-piece.md", f"It starts with {PW[:9]}.\n"))
ok("leak check: a piece of such a value is flagged", rc == 1, o)
rc, o = chk(d, out("r1-und-ok.md", "The user harbor_admin logs in to the staging DB; `DB_PASSWORD` is in `.env:1`, the README and a test.\n"))
ok("leak check: the words round a repeated value are not flagged", rc == 0, o)

long_json = json.dumps({"installed": {"client_id": "1234-abc.apps.googleusercontent.com", "project_id": "orders", "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token",
                                      "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs", "client_secret": "GOCSPX-9aB8cD7eF6gH5iJ4kL3mN2oP1", "redirect_uris": ["http://localhost", "http://localhost:8080/callback", "http://127.0.0.1:9000/oauth2/callback/long/path"]}})
long_cfg = json.dumps({"Logging": {"x": "y" * 600}, "ConnectionStrings": {"Password": "Appsett1ngsPw_551"}})
d = repo("r1-long", {"credentials.json": long_json + "\n", "appsettings.json": long_cfg + "\n"})
ok("(setup) the one-line JSON files are longer than 400 and 500 characters", len(long_json) > 400 and len(long_cfg) > 500)
rc, o = chk(d, out("r1-long.md", "client secret GOCSPX-9aB8cD7eF6gH5iJ4kL3mN2oP1\n"))
ok("leak check: client_secret on a one-line credentials.json is flagged", rc == 1, o)
rc, o = chk(d, out("r1-long2.md", "password Appsett1ngsPw_551\n"))
ok("leak check: a password on a one-line JSON config is flagged", rc == 1, o)
rc, o, _ = inv(d)
ok("inventory: a one-line JSON config gives a lead", "appsettings.json:1" in o, o[-500:])

d = repo("r1-inkey", {"auth.py": 'def check(blob):\n    if "-----BEGIN PRIVATE KEY-----" in blob:\n        raise ValueError("PRIVATE KEY found in uploadedConfigurationDocument")\n\ndef verifyWebhookSignatureHandler(req):\n    return configurationSettingsObject\n',
                      "enc.pem": "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0123456789ABCDEF0123456789ABCDEF\n\n" + "\n".join(BODY) + "\nab12\n-----END RSA PRIVATE KEY-----\n",
                      "k.py": 'KEY = ("-----BEGIN PRIVATE KEY-----\\n"\n       "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODkw\\n"\n       "-----END PRIVATE KEY-----\\n")\nhandlerRegistrationTableName = 1\n',
                      "ci.yml": "deploy_key: |\n  -----BEGIN OPENSSH PRIVATE KEY-----\n  b3BlbnNzaC1rZXktdjEAAAAABG5vbmVBQUFBQUFBQUFB\n  -----END OPENSSH PRIVATE KEY-----\nnextStepAfterTheDeployKey: 1\n"})
rc, o = chk(d, out("r1-inkey-ok.md", "`verifyWebhookSignatureHandler` returns `configurationSettingsObject`; `check` rejects an uploadedConfigurationDocument. `handlerRegistrationTableName` and nextStepAfterTheDeployKey are settings.\n"))
ok("leak check: code after a line that names a key header is not a key body", rc == 0, o)
for nm, body in {"encrypted-pem": BODY[1][:24], "concatenated": "QUJDREVGR0hJSktMTU5P", "yaml-block": "b3BlbnNzaC1rZXktdjEAAAAA"}.items():
    rc, o = chk(d, out(f"r1-key-{nm}.md", f"body {body}\n"))
    ok(f"leak check: {nm} key body is flagged", rc == 1, o)

TOK = "Tk9aB8cD7eF6gH5i"
d = repo("r1-spec", {"package.json": '{"name":"r","workspaces":["p/*"]}', "p/a/package.json": json.dumps({"name": "a", "scripts": {"pub": f"npm publish --registry https://deploy:{TOK}@npm.corp-registry.io/"}, "dependencies": {"privlib": f"git+https://x-access-token:{TOK}@github.com/org/privlib.git"}}),
                     "p/b/package.json": '{"name":"b","dependencies":{"privlib":"^1.0.0"}}',
                     "py/pyproject.toml": f'[project]\nname = "py"\nversion = "1"\ndependencies = ["lib @ git+https://user:{TOK}@github.com/org/lib.git"]\n[tool.poetry.dependencies]\nother = {{git = "https://user:{TOK}@github.com/org/other.git"}}\n',
                     "py/requirements.txt": "lib==1.0\n"})
j = M / "_out" / "r1-spec.json"
rc, o, _ = inv(d, "--json", str(j))
ok("inventory: a token in a dependency spec or a script is not in the summary or the JSON", rc == 0 and "privlib" in o and TOK[:6] not in o and TOK[:6] not in j.read_text(), o[-600:])

files = {f"aaa_tests/test_{i:02}.py": 'password = "fakepass%04d"\n' % i for i in range(45)}
files["src/pay.py"] = f'KEY = "{LIVE}"\n'
d = repo("r1-many", files)
j = M / "_out" / "r1-many.json"
rc, o, _ = inv(d, "--json", str(j))
sec = json.loads(j.read_text())["possible_secrets"]
ok("inventory: all leads are in the JSON, product files first", len(sec) == 46 and sec[0]["file"] == "src/pay.py", str(len(sec)))
ok("inventory: the summary gives the true count and says that there are more", "Possible secrets (46)" in o and "`src/pay.py:1`" in o and "and 31 more (see JSON)" in o, o[-900:])

BASE = {"package.json": '{"name":"r","workspaces":["p/*"]}', "p/b/package.json": '{"name":"b","dependencies":{"a":"^1.0.0"}}'}
for nm, extra in {"version number": {"p/a/package.json": '{"name":"a","version":1}'}, "name mapping": {"p/a/package.json": '{"name":{"x":1}}'}, "name list": {"p/a/package.json": '{"name":["b"]}'},
                  "python name number": {"p/a/pyproject.toml": "[project]\nname = 5\nversion = 2\n"}, "uv members number": {"pyproject.toml": "[tool.uv.workspace]\nmembers = 5\n"},
                  "rush projects number": {"rush.json": '{"projects": 123}'}, "cargo members number": {"Cargo.toml": "[workspace]\nmembers = 123\n"}, "cargo exclude number": {"Cargo.toml": '[workspace]\nmembers = ["c/*"]\nexclude = 123\n'},
                  "turbo dependsOn number": {"turbo.json": '{"tasks":{"build":{"dependsOn":123}}}', ".github/workflows/ci.yml": "run: npx turbo build\n"},
                  "turbo dependsOn mapping": {"turbo.json": '{"tasks":{"build":{"dependsOn":[{"a":1}]}}}', ".github/workflows/ci.yml": "run: npx turbo build\n"},
                  "package.json list": {"p/a/package.json": "[1, 2]"}}.items():
    d = repo("r1-bad-" + nm.replace(" ", "-"), {**BASE, **extra})
    rc, o, e = inv(d)
    ok(f"malformed {nm}: the run does not stop", rc == 0 and "## Packages" in o, e[-300:])
d = repo("r1-bad-cargo-string", {"Cargo.toml": '[workspace]\nmembers = "crates/*"\n', "crates/a/Cargo.toml": '[package]\nname = "a"\nversion = "0.1.0"\n'})
rc, o, e = inv(d)
ok("cargo members as a string: a warning, no problem line for each character", rc == 0 and "pattern `c`" not in o and "## Warnings" in o and "`Cargo.toml`" in o.split("- **Shape")[0], o[:700] + e[-300:])
d = repo("r1-bad-list", {**BASE, "p/a/package.json": "[1, 2]"})
rc, o, e = inv(d)
ok("a package.json that is a list is named in Warnings", "## Warnings" in o and "p/a/package.json" in o.split("- **Shape")[0], o[:500])

for style, body in {"multi-line flow": 'packages: [\n  "apps/*",   # the apps\n  "packages/*"\n]\n', "flow with [ in a comment": 'packages: ["apps/*", "packages/*"] # [legacy]\n', "after ---": "---\npackages:\n  - apps/*\n  - packages/*\n"}.items():
    d = repo("r1-yaml-" + style.replace(" ", "-").replace("[", "b"), {"pnpm-workspace.yaml": body, "package.json": '{"name":"r"}', "apps/web/package.json": '{"name":"web"}', "packages/ui/package.json": '{"name":"ui"}'})
    rc, o, _ = inv(d)
    ok(f"pnpm-workspace.yaml {style}: 2 members", "→ 2 members" in o and "patterns ['apps/*', 'packages/*']" in o, o[:900])
d = repo("r1-yaml-unread", {"pnpm-workspace.yaml": "packages: &p\n  ? apps/*\n", "package.json": '{"name":"r"}', "apps/web/package.json": '{"name":"web"}'})
rc, o, _ = inv(d)
ok("pnpm-workspace.yaml with a `packages:` key that gives no pattern is named in Warnings", "## Warnings" in o and "pnpm-workspace.yaml" in o.split("- **Shape")[0], o[:500])
d = repo("r1-yaml-nokey", {"pnpm-workspace.yaml": "catalog:\n  react: ^19.0.0\n", "package.json": '{"name":"r"}'})
rc, o, _ = inv(d)
ok("pnpm-workspace.yaml with no `packages:` key gives no warning", "## Warnings" not in o, o[:500])

d = repo("r1-gowork", {"go.work": 'go 1.22\nuse ./svc/worker // background worker\nuse "./svc/api"\n', "svc/worker/go.mod": "module ex/worker\n", "svc/api/go.mod": "module ex/api\n"})
rc, o, _ = inv(d)
ok("go.work: one-line `use` with a comment or quotes", "Workspace problems" not in o and "→ 2 members" in o, o[:900])

d = repo("r1-compose-short", {"docker-compose.yml": "services:\n  api:\n    build: ./api\n  web:\n    build: ./web\n  img:\n    image: nginx\n  flow:\n    build: {context: ./web}\n", "web/Dockerfile": "FROM scratch\n", "api/main.go": "package main\n"})
rc, o, _ = inv(d)
ok("compose: the short form `build: ./api` is checked", "no Dockerfile at `api/Dockerfile`" in o and "at `web/" not in o and "context `{" not in o, o[-700:])

# The tree check of SKILL.md steps 1 and 6, with the two commands as written there.
d = repo("r1-tree", {".gitignore": "__pycache__/\ntarget/\ngo.work.sum\nnode_modules/\n", "a.py": "x = 1\n", "node_modules/x/index.js": "1\n"})
subprocess.run(["git", "-C", str(d), "add", "-A"], check=True)
subprocess.run(["git", "-C", str(d), "-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "x"], check=True)
skill = (SK.parent / "SKILL.md").read_text()
cmds = re.findall(r"^\s*(git -C <root> status[^\n|>]*?)\s*(?:>|\|)", skill, re.M)
ok("(setup) SKILL.md has the status command twice, the same text", len(cmds) == 2 and cmds[0] == cmds[1], str(cmds))
def status():
    return subprocess.run(cmds[0].replace("<root>", str(d)), shell=True, capture_output=True, text=True).stdout
before = status()
for rel in ("__pycache__/a.pyc", "target/out", "go.work.sum", "node_modules/x/new.js", "CONTEXT.md"):
    (d / rel).parent.mkdir(parents=True, exist_ok=True); (d / rel).write_text("x")
new = sorted(set(status().splitlines()) - set(before.splitlines()))
ok("tree check: new git-ignored files are seen, also in an old ignored folder", sorted(l.split(" ", 1)[1] for l in new) == ["CONTEXT.md", "__pycache__/a.pyc", "go.work.sum", "node_modules/x/new.js", "target/out"], str(new))


# ==== round 2
# A: ordinary words and plain settings (opus D3 = fable D1 = gemini D2)
d = repo("r2-words", {".env": "DB_PASSWORD=password\nTOKEN_ISSUER=harbor-api\nAPI_KEY_HEADER=X-Api-Key\nTLS_KEY_FILE=/etc/ssl/private/server.key\nPASSWORD_HASH_ALGO=argon2id\nPRIVATE_NETWORK=internal-vpc\nGOOGLE_APPLICATION_CREDENTIALS=service-account.json\nTOKEN_AUDIENCE=harbor-ledger\nSECRET_KEY_BASE=Rb7x2Kq9mZ4wT1vN8pL3\nDB_PASSWORD_REPLICA=Jk4nn2Lw9QxT\n",
                      "docker-compose.yml": "services:\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: postgres\n      POSTGRES_USER: postgres\n",
                      "package.json": '{"name": "harbor-api", "description": "harbor-ledger API"}',
                      "Dockerfile": "FROM node:22\nCOPY service-account.json /app/\nCOPY certs/server.key /etc/ssl/private/server.key\n",
                      "src/auth.ts": 'const algo = "argon2id";\nconst header = "X-Api-Key";\nconst net = "internal-vpc";\n// checks the password of the user\n',
                      "src/schema.ts": 'export const user = { password: "string", name: "string" };\nexport const org = { name: "string" };\n',
                      "locales/en.json": '{\n  "password": "Password",\n  "title": "Password reset"\n}\n',
                      "tests/login.test.ts": 'login({ password: "password", token: "test-token" });\n// uses test-token\n',
                      "README.md": "Rails secret: Rb7x2Kq9mZ4wT1vN8pL3\n"})
rc, o = chk(d, out("r2-words.md", "# harbor-api\n\nThe harbor-ledger API. It uses postgres. A password is committed in `.env:1`.\nPasswords are hashed with argon2id. Clients send the key in the `X-Api-Key` header, on internal-vpc.\n`service-account.json` and `/etc/ssl/private/server.key` are copied by the Dockerfile.\nThe schema field is of type string; the Password label; the test uses test-token.\n"))
ok("leak check: ordinary words, names, paths and plain settings are clean", rc == 0, o)
rc, o = chk(d, out("r2-words-leak.md", "base Rb7x2Kq9mZ4wT1vN8pL3\n"))
ok("leak check: SECRET_KEY_BASE value (also in the README) is flagged", rc == 1, o)
rc, o = chk(d, out("r2-words-leak2.md", "replica Jk4nn2Lw9QxT\n"))
ok("leak check: DB_PASSWORD_REPLICA value is flagged", rc == 1, o)

# B: a token as the user of a URL (opus D1 = fable D2)
TOK = "9f8e7d6c5b4a39281706" + "f5e4d3c2b1a098765432"
PAT = "github_pat_" + "11ABCDEFG0aBcDeFgHiJkL_mNoPqRsTuVwXyZ0123456789"
GL = "glpat-" + "Zk81mQ7xRt2LpW9sVb4N"
d = repo("r2-urltok", {"package.json": json.dumps({"name": "r", "workspaces": ["apps/*"]}),
                       "apps/a/package.json": json.dumps({"name": "a", "dependencies": {"priv": f"git+https://{TOK}:x-oauth-basic@github.com/acme/priv.git#v1", "p2": f"git+https://{GL}@gitlab.com/acme/p2.git#v1", "p3": f"git+https://{PAT}@github.com/acme/p3.git#v1", "p4": "git+ssh://git@github.com/acme/p4.git#v1"}}),
                       "apps/b/package.json": json.dumps({"name": "b", "dependencies": {"priv": f"git+https://{TOK}:x-oauth-basic@github.com/acme/priv.git#v2", "p2": f"git+https://{GL}@gitlab.com/acme/p2.git#v2", "p3": f"git+https://{PAT}@github.com/acme/p3.git#v2", "p4": "git+ssh://git@github.com/acme/p4.git#v2"}}),
                       ".env": "SENTRY_DSN=https://0123456789abcdef0123456789abcdef@o1.ingest.sentry.io/42\nDATABASE_URL=postgres://harbor_admin:Pr0dPw_88231x@harbor-prod-db.internal:5432/app\n",
                       "src/a.py": f'TOKEN_NAME = "{PAT}"\n'})
j = M / "_out" / "r2-urltok.json"
rc, o, _ = inv(d, "--json", str(j))
both = o + j.read_text()
ok("inventory: no character of a URL user token in the summary or the JSON", not any(x[:12] in both or x[-12:] in both for x in (TOK, GL, PAT)), "\n".join(l for l in o.splitlines() if "git+" in l))
ok("inventory: a plain URL user (`git@`) stays", "git+ssh://git@github.com/acme/p4.git" in o, o[-900:])
for nm, body in {"user-token": TOK, "user-only": GL, "github_pat": PAT, "sentry-dsn": "0123456789abcdef0123456789abcdef"}.items():
    rc, o = chk(d, out(f"r2-url-{nm}.md", f"value {body[:20]}\n"))
    ok(f"leak check: {nm} is flagged", rc == 1, o)
rc, o = chk(d, out("r2-url-ok.md", "`postgres://harbor_admin:****@harbor-prod-db.internal:5432/app` in `.env:2`; the Sentry DSN host is o1.ingest.sentry.io; `priv` is pinned by `git+https://****:****@github.com/acme/priv.git#v1`.\n"))
ok("leak check: a masked URL with its user and host is clean", rc == 0, o)

# C: .npmrc and .pypirc (opus D2)
d = repo("r2-rc", {".npmrc": "//registry.npmjs.org/:_authToken=npm_Q7kfZ2mXw9LpT4vB8nR1\nregistry=https://registry.npmjs.org/\n//legacy.example.org/:_auth=dXNlcjpQYXNzdzByZDk5MTE=\nalways-auth=true\n",
                   ".pypirc": "[pypi]\nusername = __token__\npassword = pypi-AgEIcHlwaS5vcmcCJDk4\n", "a.py": "x = 1\n"})
rc, o, _ = inv(d)
ok("inventory: .npmrc and .pypirc give leads", ".npmrc:1" in o and ".npmrc:3" in o and ".pypirc:3" in o and ".npmrc:2" not in o and ".npmrc:4" not in o, o[-600:])
for nm, body in {"npmrc-authToken": "npm_Q7kfZ2mXw9LpT4vB8nR1", "npmrc-auth": "dXNlcjpQYXNzdzByZDk5MTE=", "pypirc": "pypi-AgEIcHlwaS5vcmcCJDk4"}.items():
    rc, o = chk(d, out(f"r2-rc-{nm}.md", f"value {body}\n"))
    ok(f"leak check: {nm} value is flagged", rc == 1, o)

# D: a line that names a key header (gemini D1)
d = repo("r2-keyname", {"validator.ts": 'export function check(blob: string) {\n  if (!blob.includes("-----BEGIN PRIVATE KEY-----")) return validateWebhookSignature2(blob);\n}\n',
                        "keys.yml": 'pem_marker: "-----BEGIN PRIVATE KEY-----"\nhandler: verifyCertificateChain9\n',
                        "markers.ts": 'export const MARKERS = [\n  "-----BEGIN RSA PRIVATE KEY-----",\n  "VerifyCertificateSignature7",\n];\n',
                        "doc.md": "Strip the -----BEGIN PRIVATE KEY----- header before decodeBase64Payload4 runs.\n",
                        "other.ts": "export function validateWebhookSignature2() {}\nexport function verifyCertificateChain9() {}\nexport const VerifyCertificateSignature7 = 1;\nexport function decodeBase64Payload4() {}\n",
                        "one.env": "x=1\n", ".env": 'SIGNING_PEM="-----BEGIN PRIVATE KEY-----\\n' + BODY[0] + '\\n' + BODY[1] + '\\n-----END PRIVATE KEY-----\\n"\n',
                        "pgp.asc": "-----BEGIN PGP PRIVATE KEY BLOCK-----\nVersion: GnuPG v2\n\nlQOYBGVxyz0BCADKq3mZ4wT1vN8pL3Rb7x2Kq9mZ4wT1vN8pL3Rb7x2Kq9mZ4wT1\n=AbCd\n-----END PGP PRIVATE KEY BLOCK-----\n",
                        "spaced.txt": "-----BEGIN RSA PRIVATE KEY----- " + BODY[1] + " " + BODY[0] + " -----END RSA PRIVATE KEY-----\n",
                        "tpl.ts": "const KEY = `-----BEGIN EC PRIVATE KEY-----\nQUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODkw\n-----END EC PRIVATE KEY-----`;\n"})
rc, o = chk(d, out("r2-keyname-ok.md", "`validateWebhookSignature2` (validator.ts:2), `verifyCertificateChain9` (keys.yml:2), `VerifyCertificateSignature7` and `decodeBase64Payload4` are the entry points.\n"))
ok("leak check: identifiers on or after a line that names a key header are clean", rc == 0, o)
for nm, body in {"env-one-line-1": BODY[0][:24], "env-one-line-2": BODY[1][-24:], "pgp": "lQOYBGVxyz0BCADKq3mZ4wT1", "template-string": "QUJDREVGR0hJSktMTU5P"}.items():
    rc, o = chk(d, out(f"r2-key-{nm}.md", f"body {body}\n"))
    ok(f"leak check: {nm} key body is flagged", rc == 1, o)
rc, o, _ = inv(repo("r2-enc", {"k.txt": "-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIIE\n", "a.py": "x=1\n"}))
ok("inventory: an ENCRYPTED PRIVATE KEY block is a lead", "k.txt:1" in o, o[-400:])
xk = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCxxxBKcwggSjAgEAAoIBAQC7VJTUt9Us8"
d = repo("r2-xxx", {"id.pem": "-----BEGIN PRIVATE KEY-----\n" + xk + "\n-----END PRIVATE KEY-----\n"})
rc, o = chk(d, out("r2-xxx.md", "body " + xk[-20:] + "\n"))
ok("leak check: a key line with `xxx` in it is known", rc == 1, o)

# E: compose short form (fable D3 = gemini note 2)
d = repo("r2-compose", {"docker-compose.yml": "services:\n  git:\n    build: https://github.com/acme/x.git#main\n  ssh:\n    build: git@github.com:acme/y.git\n  arg:\n    build:\n      context: ./web\n      args:\n        build: \"1\"\n      labels:\n        build: nightly\n  api:\n    build: ./api\nx-common: &c\n  build: ./common\n", "web/Dockerfile": "FROM scratch\n"})
rc, o, _ = inv(d)
ok("compose: a git URL context and a `build` key under args/labels give no build risk", "github.com" not in o.split("Build")[-1] and "`1/Dockerfile`" not in o and "nightly" not in o, o[-800:])
ok("compose: the short form is still checked, also under an x- key", "no Dockerfile at `api/Dockerfile`" in o and "no Dockerfile at `common/Dockerfile`" in o, o[-800:])

# notes
d = repo("r2-yaml-quoted", {"pnpm-workspace.yaml": '"packages":\n  - apps/*\n', "package.json": '{"name":"r"}', "apps/web/package.json": '{"name":"web"}'})
rc, o, _ = inv(d)
ok("pnpm-workspace.yaml with a quoted key: members are read or the file is in Warnings", "→ 1 members" in o or ("## Warnings" in o and "pnpm-workspace.yaml" in o.split("- **Shape")[0]), o[:600])
d = repo("r2-yaml-empty", {"pnpm-workspace.yaml": "packages: []\n", "package.json": '{"name":"r"}'})
rc, o, _ = inv(d)
ok("pnpm-workspace.yaml with `packages: []` gives no warning", "## Warnings" not in o, o[:400])
d = repo("r2-ws-type", {"package.json": '{"name":"r","workspaces":{"packages":"apps/*"}}', "lerna.json": '{"packages":"apps/*"}'})
rc, o, _ = inv(d)
ok("workspaces.packages and lerna packages that are not lists are named in Warnings", "## Warnings" in o and "package.json" in o.split("- **Shape")[0] and "lerna.json" in o.split("- **Shape")[0], o[:600])
desc = re.search(r"^description: (.*)$", skill, re.M).group(1)
ok("SKILL.md description is 1024 bytes or less", len(desc.encode()) <= 1024, str(len(desc.encode())))

# ================= round 3
# A: plain settings and paths (opus D1 = fable D2 = gemini D1)
d = repo("r3-settings", {
    ".env": "TOKEN_ENDPOINT=/oauth2/token\nKMS_KEY_REGION=eu-west-1\nTOKEN_CLIENT_ID=web-app-v2\nJWT_KEY_ID=harbor-2024-01\n"
            "S3_PRIVATE_BUCKET=harbor-uploads-prod-2024\nJWT_PRIVATE_KEY=./keys/jwt.pem\nGOOGLE_APPLICATION_CREDENTIALS=/var/run/secrets/gcp/key.json\n"
            "SSH_PRIVATE_KEY=~/.ssh/id_deploy\nAUTH_TOKEN_ENDPOINT=/oauth2/v2/token\nVAULT_SECRET_ID=9f3c2b7a-1d4e-4f6a-8b2c-0e1f2a3b4c5d\nAPI_TOKEN=realKey8842xYzQ\n",
    "keys/jwt.pem": "x\n", "main.tf": 'region = "eu-west-1"\n', "src/a.js": 'app.post("/oauth2/token", h); const c = "web-app-v2";\n',
    "README.md": "Use realKey8842xYzQ for local runs. Bucket harbor-uploads-prod-2024, key id harbor-2024-01.\n",
    "chart/values.yaml": "auth:\n  existingSecret: harbor-postgres14\ndb:\n  name: harbor-postgres14\n"})
rc, o = chk(d, out("r3-settings.md", "Route /oauth2/token and /oauth2/v2/token. Region eu-west-1. Client id web-app-v2. Key id harbor-2024-01.\n"
    "Bucket harbor-uploads-prod-2024. The key is at ./keys/jwt.pem (keys/jwt.pem). Credentials at /var/run/secrets/gcp/key.json and ~/.ssh/id_deploy.\nHelm secret harbor-postgres14.\n"))
ok("r3: routes, a region, ids, a bucket, paths and a Helm secret name are not flagged", rc == 0 and "clean" in o, o)
rc, o = chk(d, out("r3-settings-leak.md", "token realKey8842xYzQ\n"))
ok("r3: a generated value that is also in the README is still flagged", rc == 1, o)
rc, o = chk(d, out("r3-settings-leak2.md", "vault 9f3c2b7a-1d4e-4f6a-8b2c-0e1f2a3b4c5d\n"))
ok("r3: VAULT_SECRET_ID (a UUID) is a secret", rc == 1, o)
d = repo("r3-subdir", {"apps/api/.env": "GOOGLE_APPLICATION_CREDENTIALS=service-account.json\nGCP_CREDENTIALS=./certs/gcp-prod-2026.json\nTLS_KEY=certs/tls-2026.key\n",
    "apps/api/service-account.json": "{}\n", "apps/api/certs/gcp-prod-2026.json": "{}\n", "apps/api/certs/tls-2026.key": "x\n", "apps/api/Dockerfile": "FROM scratch\nCOPY . .\n"})
rc, o = chk(d, out("r3-subdir.md", "- **Where:** apps/api/service-account.json, apps/api/certs/gcp-prod-2026.json, apps/api/certs/tls-2026.key\n"))
ok("r3: a path relative to the folder of a nested .env is no secret", rc == 0, o)
d = repo("r3-b64", {".env": "AWS_SECRET_ACCESS_KEY=/x3YzAbC9dEfGh1JkLmN0pQrStUvWxYz+aB/cD4e\n"})
rc, o = chk(d, out("r3-b64.md", "key /x3YzAbC9dEfGh1JkLmN0pQrStUvWxYz+aB/cD4e\n"))
ok("r3: a base64 secret that starts with `/` is still a secret", rc == 1, o)

# B: URL user (opus D1 = gemini D2, fable note 5, gemini note 1)
TOK = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4"
d = repo("r3-user", {".env": "DATABASE_URL=postgres://reconciliation_service_user:Sup3rS3cretPass!@prod-db.acme.internal:5432/app\n"
                             "AMQP_URL=amqp://harbor_production_user_01:An0therPassw0rd@mq.acme.internal\n",
    "package.json": json.dumps({"name": "r", "dependencies": {"a": f"git+https://{TOK}:x-oauth-basic@github.com/acme/a.git", "b": f"https://{TOK}@github.com/acme/b.git",
                                                               "c": "https://svc-harbor-api-production@git.acme.internal/c.git"}})})
rc, o = chk(d, out("r3-user.md", "postgres://reconciliation_service_user:****@prod-db.acme.internal:5432/app and amqp://harbor_production_user_01:****@mq.acme.internal\n"
                                 "The token URL has the form `<token>:x-oauth-basic@github.com`. User svc-harbor-api-production.\n"))
ok("r3: a long URL user with a masked password, and `x-oauth-basic`, are not flagged", rc == 0, o)
rc, o = chk(d, out("r3-user-leak.md", f"token {TOK}\n"))
ok("r3: a token as the URL user is still flagged", rc == 1, o)
rc, o = chk(d, out("r3-user-leak2.md", "pw Sup3rS3cretPass! and An0therPassw0rd\n"))
ok("r3: the passwords of those URLs are still flagged", rc == 1 and o.count("LEAK") == 2, o)
rc, o, _ = inv(d, "--json", str(M / "_out" / "r3-user.json"))
ok("r3: the token user is masked in the summary and the JSON", TOK not in o and TOK not in (M / "_out" / "r3-user.json").read_text(), o[-600:])

# C: a token in the query of a URL (fable D1)
GH = "GHSAT0AAAAAACXYZ1234ABCDEFGHIJKLMNOPQRS"; SIG = "k9%2Fw3Bq7LmZx1Yt5Rr8Nn2Vv6Cc4Dd0Ee%3D"
d = repo("r3-query", {"pyproject.toml": f'[project]\nname = "svc"\nversion = "1"\ndependencies = [\n  "acme-billing @ https://raw.githubusercontent.com/acme/wheels/main/acme_billing-2.1.0-py3-none-any.whl?token={GH}",\n'
                                        f'  "acme-core @ https://acme.blob.core.windows.net/w/acme_core-1.0-py3-none-any.whl?sv=2022-11-02&sr=b&sig={SIG}",\n]\n',
                      "requirements.txt": "acme-billing==2.0.0\nacme-core==0.9\n",
                      "src/a.py": 'u = f"https://api.acme.io/v1/items?token={token}&page=2"\nv = "https://api.acme.io/x?access_token=" + t\nw = "/search?sort=name&key=uploads/file.png"\n'})
rc, o, _ = inv(d, "--json", str(M / "_out" / "r3-query.json"))
ok("r3: a token or signature in a URL query is not printed", GH not in o and SIG not in o and GH not in (M / "_out" / "r3-query.json").read_text() and SIG not in (M / "_out" / "r3-query.json").read_text(), o[-900:])
ok("r3: the query token is a lead", "pyproject.toml:5" in o and "pyproject.toml:6" in o, o[-900:])
ok("r3: a query with a variable is no lead", "src/a.py" not in o.split("ossible secrets")[-1], o[-900:])
rc, o = chk(d, out("r3-query.md", f"pin https://raw.githubusercontent.com/acme/wheels/main/acme_billing-2.1.0-py3-none-any.whl?token={GH}\nsig {SIG}\n"))
ok("r3: the leak check knows the query token and the signature", rc == 1 and o.count("LEAK") == 2, o)

# D: compose (gemini D3, opus note)
d = repo("r3-compose", {"docker-compose.yml": "x-build-base: &build-base\n  context: ./base\nservices:\n  a:\n    build: *build-base\n  b:\n    build: &api_build\n      context: ./api\n"
    "    # context: ./deprecated-worker\n  c:\n    build:\n      context: ./web  # the web app\n      args:\n# a comment at column 0\n        build: \"2\"\n  d:\n    build: ./missing # short\n",
    "web/Dockerfile": "FROM scratch\n", "base/Dockerfile": "FROM scratch\n"})
rc, o, _ = inv(d)
br = o.split("ship risks")[-1]
ok("r3 compose: a comment, an anchor, an alias and a comment before `build:` under args give no risk", "deprecated" not in br and "build-base" not in br and "api_build" not in br and "`2/Dockerfile`" not in br, br[:900])
ok("r3 compose: true lines are still found", "`api/Dockerfile`" in br and "`missing/Dockerfile`" in br and "`web/Dockerfile`" not in br, br[:900])

# notes
d = repo("r3-ws-num", {"package.json": '{"name":"r","workspaces":123}'})
rc, o, _ = inv(d)
ok("r3: `workspaces` of a wrong type is named in Warnings", rc == 0 and "## Warnings" in o and "package.json" in o.split("- **Shape")[0], o[:500])
rc, o, _ = inv(repo("r3-nocommit", {"a.py": "x=1\n"}))
ok("r3: a git repo with no commit prints no `None`", "None" not in o, o[:500])
d = repo("r3-plus", {"a.txt": "K = \"-----BEGIN PRIVATE KEY-----\\n\" +\n" + "+" * 3900 + "!\n"})
t0 = time.time(); rc, o = chk(d, out("r3-plus.md", "x\n")); dt = time.time() - t0
ok("r3: a line of `+` after a BEGIN line takes under 2 s", rc == 0 and dt < 2, f"{dt:.1f}s {o}")


# ---- round 4
d = repo("r4-words", {".env": "DB_PASSWORD=Harbor-Prod-2024\nADMIN_PASS=admin-pass-123\nSMTP_PASS=mail.acme.2023\nJWT_SIGNING_KEY_ID=ledger-2025-03\nAPPLE_PRIVATE_KEY_ID=ABC123DEFG\n",
                      "config.yml": "signing_key_id: ledger-2025-03\napi_key_id: billing-2025-01\naccess-key-id: 'apple-ABC123DEFG'\n",
                      "docs/setup.md": "Default login: Harbor-Prod-2024 / admin-pass-123. Mail: mail.acme.2023. Key id ledger-2025-03, billing-2025-01, ABC123DEFG.\n",
                      "values.yaml": "existing_secret: harbor-postgres14\nexisting-secret: harbor-redis-7\n"})
rc, o = chk(d, out("r4-words.md", "DB: Harbor-Prod-2024\nadmin: admin-pass-123\nmail: mail.acme.2023\n"))
ok("r4: a password of words and a year that is in two repo files is flagged", rc == 1 and o.count("LEAK") == 3, o)
rc, o = chk(d, out("r4-keyid.md", "The key id is `ledger-2025-03` (`billing-2025-01` for billing, `ABC123DEFG` for Apple). Secrets `harbor-postgres14`, `harbor-redis-7`.\n"))
ok("r4: a key id and the name of a Helm secret are not flagged", rc == 0, o)
rc, o, _ = inv(d)
sec = o.split("## Possible secrets")[-1].split("\n## ")[0] if "## Possible secrets" in o else ""
ok("r4: a key id, `existing_secret` and `existing-secret` are no lead", "values.yaml" not in sec and "config.yml" not in sec and ".env:4" not in sec and ".env:5" not in sec, sec)

B64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBD"
PATHS = ["~/.ssh/id_ed25519", "/home/deploy/.ssh/id_ed25519", "./certs/serviceAccount.pem", "/etc/gcp/acme-prod-384912.json",
         "/var/run/secrets/k8s/serviceaccount/token", "/Users/dev/keys/jwt.pem", "../shared/tls_2026-01.key"]
d = repo("r4-paths", {".env": "".join(f"APP_{n}_PRIVATE_KEY={p}\n" for n, p in enumerate(PATHS)) + f"SIGNING_SECRET={B64}\nAWS_SECRET_ACCESS_KEY=/aB3dEf9gHiJkLmNoPqRsTuVwXyZ0123456789abc\n",
                      "config.yml": "".join(f"token_{n}: {p}\n" for n, p in enumerate(PATHS))})
rc, o = chk(d, out("r4-paths.md", "".join(f"- `{p}`\n" for p in PATHS)))
ok("r4: a path is no secret (5 digits, camelCase, `k8s`, a dot folder)", rc == 0, o)
rc, o = chk(d, out("r4-b64.md", f"{B64}\n/aB3dEf9gHiJkLmNoPqRsTuVwXyZ0123456789abc\n"))
ok("r4: a base64 value with a start of `/` is still a secret", rc == 1 and o.count("LEAK") == 2, o)
rc, o, _ = inv(d)
sec = o.split("## Possible secrets")[-1].split("\n## ")[0]
ok("r4: a path is no lead, the base64 values are", "config.yml" not in sec and ".env:8" in sec and ".env:9" in sec and ".env:1`" not in sec and ".env:5" not in sec, sec)

d = repo("r4-query", {"package.json": json.dumps({"name": "q", "dependencies": {"a": "https://h.example.org/a.tgz?access_key=Qw8rTy2uIo5p", "b": "https://h.example.org/b.tgz?api-key=Zx7cVb3nMa1s"}}),
                      "README.md": "[next](https://api.acme.io/v1?page_token=nextpage)1\n",
                      "app.properties": "api.key=Kd83jsQ0pLz7\nstripe.secret.key=Tr5vBn2mXc9w\n"})
rc, o, _ = inv(d, "--json", str(M / "r4-query.json"))
js = (M / "r4-query.json").read_text()
ok("r4: `access_key=` and `api-key=` in a URL query are masked", not any(v in o + js for v in ("Qw8rTy2uIo5p", "Zx7cVb3nMa1s")), o[-600:])
sec = o.split("## Possible secrets")[-1].split("\n## ")[0]
ok("r4: a query value with no digit before `)` is no lead; `api.key=` in .properties is", "README.md" not in sec and "app.properties:1" in sec and "app.properties:2" in sec, sec)
rc, o = chk(d, out("r4-query.md", "keys Kd83jsQ0pLz7 and Qw8rTy2uIo5p\n"))
ok("r4: the `api.key` value and the query value are flagged", rc == 1 and o.count("LEAK") == 2, o)

d = repo("r4-tabs", {"a.txt": "K = \"-----BEGIN PRIVATE KEY-----\\n\" +\n" + "\t" * 100000 + ";\n"})
t0 = time.time(); rc, o = chk(d, out("r4-tabs.md", "x\n")); dt = time.time() - t0
ok("r4: a line of 100000 tabs after a BEGIN line takes under 3 s", rc == 0 and dt < 3, f"{dt:.1f}s {o}")
rc, o, _ = inv(repo("r4-nocommit", {"a.py": "x=1\n"}))
ok("r4: a git repo with no commit prints its branch name", "branch ``" not in o and "no commits" in o, o[:500])

# ---- round 5
CS = ["Vx7pQ2mLs9Tz4Kd", "Hn5wRt8yUc3Xb6Mq", "Jk4sDf7gHl2Zx9Cv"]
d = repo("r5-dsn", {"src/Api/appsettings.json": '{\n  "ConnectionStrings": {\n    "DefaultConnection": "Server=sql-prod.acme.internal;Database=orders;User Id=orders_app;Password=%s;Encrypt=True;"\n  }\n}\n' % CS[0],
                    "internal/db/db.go": 'package db\n\nconst dsn = "host=pg-prod.acme.internal user=orders password=%s dbname=orders sslmode=require"\n' % CS[1],
                    "app/settings.py": 'import os, psycopg2\nconn = psycopg2.connect("dbname=orders user=orders password=%s host=pg-prod.acme.internal")\n' % CS[2]
                                       + 'c2 = connect(host=host, user=user, password=db_password, port=5432)\nc3 = connect(host="db", user="u", password=os.environ["DB_PASSWORD"])\n'
                                         'c4 = connect(host="db", password=os.getenv("DB_PASSWORD"), user=settings.USER)\nS = "Server=x;Uid=sa;Pwd={password};"\nT = f"host={h} user={u} password={pw} dbname=x"\n'
                                         'U = "Server=x;Database=y;User Id=sa;Password=${DB_PASSWORD};"\nV = "host=%s password=%s" % (h, p)\n',
                    "package.json": json.dumps({"name": "r5", "scripts": {"db": "psql 'host=pg-prod.acme.internal user=orders password=Wm3nBv6cXz1Lk8Qj'"}})})
rc, o, _ = inv(d, "--json", str(M / "r5-dsn.json"))
sec = o.split("## Possible secrets")[-1].split("\n## ")[0] if "## Possible secrets" in o else ""
ok("r5: a password in a connection string of pairs is a lead (.NET, Go, Python)", all(x in sec for x in ("appsettings.json:3", "db.go:3", "settings.py:2")), sec)
ok("r5: a variable, a call or a template as the password is no lead", not re.search(r"settings\.py:(?!2\b)\d", sec), sec)
ok("r5: the summary and the JSON hold no connection string password", not any(v in o + (M / "r5-dsn.json").read_text() for v in CS + ["Wm3nBv6cXz1Lk8Qj"]), sec)
rc, o = chk(d, out("r5-dsn.md", "".join(f"{n} {v}\n" for n, v in enumerate(CS))))
ok("r5: the connection string passwords are flagged", rc == 1 and o.count("LEAK") == 3, o)
rc, o = chk(d, out("r5-dsn-ok.md", "`DefaultConnection` (`appsettings.json:3`) holds the password of `orders_app` on `sql-prod.acme.internal` (masked). The DSN of `db.go:3` has `sslmode=require`.\n"))
ok("r5: the host, user and settings of a connection string are not flagged", rc == 0, o)

d = repo("r5-relpath", {".env": "SSL_KEY=certs/server.key\nJWT_PRIVATE_KEY=keys/jwt.pem\nDB_SECRET=myapp/prod/db-v2\nPASSWORD_HASHER=argon2id\nREAL_PASSWORD=Qx7rT2vL9mPw\nAWS_SECRET_ACCESS_KEY=abc9/Xy7Zq2LmN8pQrSabc9Xy7Zq2LmN8pQrS1234\n",
                        "infra/main.tf": 'resource "aws_secretsmanager_secret" "db" {\n  name = "myapp/prod/db-v2"\n}\n',
                        "app.properties": "jwt.private.key=classpath:certs/private-2026.pem\nrsa.private-key=file:/etc/keys/rsaKey01.pem\n"})
rc, o = chk(d, out("r5-relpath.md", "`SSL_KEY` is `certs/server.key`; `JWT_PRIVATE_KEY` is `keys/jwt.pem` (not in the repo). The DB password is in the Secrets Manager secret `myapp/prod/db-v2`. Hashed with `argon2id`. Keys: `classpath:certs/private-2026.pem`, `file:/etc/keys/rsaKey01.pem`.\n"))
ok("r5: a relative path in lower case, the name of a secret with `/`, a hasher and a `classpath:` value are not flagged", rc == 0, o)
rc, o = chk(d, out("r5-relpath-leak.md", "Qx7rT2vL9mPw\nabc9/Xy7Zq2LmN8pQrSabc9Xy7Zq2LmN8pQrS1234\n"))
ok("r5: a base64 value with `/` in it and no `/` at its start is still a secret", rc == 1 and o.count("LEAK") == 2, o)

d = repo("r5-fallback", {"app.py": 'import os\nK = os.environ.get("SIGNING_KEY", "sgn_9f8e7d6c5b4a3210")\n'})
rc, o = chk(d, out("r5-fallback.md", "fallback sgn_9f8e7d6c5b4a3210\n"))
ok("r5: the fallback of a `SIGNING_KEY` variable is flagged", rc == 1, o)
d = repo("r5-open", {"a.txt": "-----BEGIN PRIVATE KEY-----" + " " * 50000 + "!\n"})
t0 = time.time(); rc, o = chk(d, out("r5-open.md", "x\n")); dt = time.time() - t0
ok("r5: 50000 spaces after a BEGIN line take under 3 s", rc == 0 and dt < 3, f"{dt:.1f}s {o}")

# ---- round 6
EOL = ["Kp4wZn8sQv2Lx7T", "Bd6yHc3mRj9Wf5N", "Tg8nXs2vLq6Zc4M", "Wm3nBv6cXz1Lk8Qj", "Zz9Yy8Xx7Ww6Vv5", "Pp9Oo8Ii7Uu6Yy5"]
d = repo("r6-eol", {".env": "ConnectionStrings__Default=Server=sql-prod.acme.internal;Database=orders;User Id=orders_app;Password=%s\nPG_CONN=host=pg-prod.acme.internal user=orders dbname=orders password=%s\n" % (EOL[0], EOL[1]),
                    "deploy/docker-compose.yml": "services:\n  api:\n    environment:\n      - ConnectionStrings__Orders=Server=mssql-prod;Database=orders;User Id=orders_app;Password=%s\n" % EOL[2],
                    "internal/db/db.go": "package db\n\nconst dsn = `host=pg-prod.acme.internal user=orders password=%s`\n" % EOL[3],
                    "appsettings.json": '{"ConnectionStrings":{"Primary":"Server=a;Database=b;Uid=u;Password=Aa1Bb2Cc3Dd4Ee5;","Replica":"Server=c;Database=d;Uid=u;Password=%s;"}}\n' % EOL[4],
                    "package.json": json.dumps({"name": "r6", "scripts": {"sync": "psql 'host=pg1 user=app password=Qq1Ww2Ee3Rr4Tt5' && psql 'host=pg2 user=app password=%s'" % EOL[5]}})})
rc, o, _ = inv(d, "--json", str(M / "r6-eol.json"))
ok("r6: the summary and the JSON hold no connection string password, also the second one of a line", not any(v in o + (M / "r6-eol.json").read_text() for v in EOL), o[-800:])
rc, o = chk(d, out("r6-eol.md", "".join(f"{n} {v}\n" for n, v in enumerate(EOL))))
ok("r6: a connection string password at the end of a line, in backticks, or the second one of a line is flagged", rc == 1 and o.count("LEAK") == 6, o)
d = repo("r6-code", {"src/db.ts": 'export function createPool({ host = "localhost", user = "app", password = process.env.DB_PASSWORD }: PoolConfig) {\n  const host = cfg.host; const password = cfg.dbPassword;\n}\n',
                     "src/Db.cs": "class Db {\n    string host = cfg.Host; string password = cfg.DatabasePassword;\n}\n",
                     "db.py": "conn = connect(host=host, user=user,\n    dbname=name, password=password\n)\n",
                     "docs/setup.md": 'Connect with `psql "host=HOST user=USER password=PASSWORD dbname=orders"`.\n',
                     "src/auth.ts": 'export const k = process.env.SIGNING_KEY || "sgn_9f8e7d6c5b4a3210";\n'})
rc, o, _ = inv(d)
sec = o.split("## Possible secrets")[-1].split("\n## ")[0] if "## Possible secrets" in o else ""
ok("r6: code with `password = <name>` and a template with `password=PASSWORD` are no lead", "connection string" not in sec, sec)
rc, o = chk(d, out("r6-code.md", "| `DB_PASSWORD` | `src/db.ts:1` | the database password |\n\nAlso `cfg.dbPassword` and `cfg.DatabasePassword`.\n"))
ok("r6: the names of that code are not flagged", rc == 0, o)
rc, o = chk(d, out("r6-fallback.md", "fallback sgn_9f8e7d6c5b4a3210\n"))
ok("r6: the `process.env` fallback of a `SIGNING_KEY` variable is flagged", rc == 1, o)

# ---- the four defects that were open after round 7
SH = ["Hx7pQ2mVz9Lk4Wn3", "Rt5yBn8cJd2Fg6Ks", "Mv4zXq9wLp3Nc7Th", "Jc6dWs1nGb8Ym5Qr", "Nf2kPz7xTv4Hd9Lc"]
d = repo("r7-shell", {"Dockerfile": "FROM python:3.12\nENV API_TOKEN=%s\nARG NPM_TOKEN=%s\nENV DB_PASSWORD %s\nENV APP_SECRET=$BUILD_SECRET\nENV TOKEN_TTL=3600seconds\n" % (SH[0], SH[1], SH[2]),
                      "scripts/deploy.sh": "#!/bin/sh\nexport DEPLOY_TOKEN=%s\nexport API_TOKEN=$(vault read -field=token secret/api)\nexport PASSWORD_FILE=/run/secrets/db1password\npass show1234mail\n" % SH[3],
                      "Makefile": "export REGISTRY_PASSWORD := %s\nTOKEN_FILE := build/token1file\n\ndeploy:\n\t./scripts/deploy.sh\n" % SH[4]})
rc, o, _ = inv(d)
sec = o.split("## Possible secrets")[-1].split("\n## ")[0] if "## Possible secrets" in o else ""
ok("r7: a secret with no quotes in a Dockerfile ENV or ARG, a shell export and a Makefile is a lead, and the summary masks it",
   all(f in sec for f in ("Dockerfile:2", "Dockerfile:3", "Dockerfile:4", "scripts/deploy.sh:2", "Makefile:1")) and not any(v in o for v in SH), sec)
ok("r7: a variable, a command, a path and a setting in those files are no lead",
   not any(f in sec for f in ("Dockerfile:5", "Dockerfile:6", "deploy.sh:3", "deploy.sh:4", "deploy.sh:5", "Makefile:2")), sec)
rc, o = chk(d, out("r7-shell.md", "".join(f"{n} {v}\n" for n, v in enumerate(SH))))
ok("r7: each of those values is flagged", rc == 1 and o.count("LEAK") == 5, o)
rc, o = chk(d, out("r7-shell-ok.md", "`API_TOKEN`, `NPM_TOKEN` and `DB_PASSWORD` are in the `Dockerfile` (masked). `PASSWORD_FILE` is /run/secrets/db1password.\n"))
ok("r7: the names and the path of those files are not flagged", rc == 0, o)

d = repo("r7-kwargs", {"db.py": "conn = connect(host=settings.DB_HOST, user=settings.DB_USER, password=settings.DB_PASSWORD\n)\npool = Pool(host=cfg.host, user=cfg.user, password=db_password_value\n)\n",
                       "web.config": '<add name="Main" connectionString="Server=sql-prod;Database=orders;User Id=app;Password=Vb3nMq8zLp5Xc2Kd</add>\n'})
rc, o, _ = inv(d)
sec = o.split("## Possible secrets")[-1].split("\n## ")[0] if "## Possible secrets" in o else ""
ok("r7: Python keyword arguments with the password at the end of a line are no lead", "db.py" not in sec, sec)
rc, o = chk(d, out("r7-kwargs.md", "| `DB_PASSWORD` | `db.py:1` | read from `settings.DB_PASSWORD` |\n\nThe pool uses db_password_value. The config ends with </add>.\n"))
ok("r7: a row that names `DB_PASSWORD` is not flagged, and an XML end tag is no part of a secret", rc == 0, o)
rc, o = chk(d, out("r7-xml.md", "pw Vb3nMq8zLp5Xc2Kd\n"))
ok("r7: the password before an XML end tag is flagged", rc == 1, o)

d = repo("r7-settings", {"src/conf.py": 'import os\nKID = os.environ.get("SIGNING_KEY_ID", "key-2024-prod-01")\nISS = os.getenv("TOKEN_ISSUER", "https-acme-auth1")\nHDR = os.environ.get("API_KEY_HEADER", "X-Acme-Api-Key1")\nHASHER = os.environ.get("PASSWORD_HASHER", "argon2id-v19x")\nREAL = os.environ.get("SIGNING_KEY", "sgn_1a2b3c4d5e6f7a8b")\n',
                         "src/conf.ts": 'export const iss = process.env.TOKEN_ISSUER || "acme-auth-prod1";\n'})
rc, o, _ = inv(d)
sec = o.split("## Possible secrets")[-1].split("\n## ")[0] if "## Possible secrets" in o else ""
ok("r7: an env fallback of a setting (`SIGNING_KEY_ID`, `TOKEN_ISSUER`, `API_KEY_HEADER`, `PASSWORD_HASHER`) is no lead, a `SIGNING_KEY` one is",
   "conf.py:6" in sec and not any(f in sec for f in ("conf.py:2", "conf.py:3", "conf.py:4", "conf.py:5", "conf.ts")), sec)
rc, o = chk(d, out("r7-settings.md", "Key id key-2024-prod-01, issuer https-acme-auth1 (acme-auth-prod1 in TS), header X-Acme-Api-Key1, hasher argon2id-v19x.\n"))
ok("r7: the values of those settings are not flagged", rc == 0, o)

d = repo("r7-dsn", {".env": "DATABASE_DSN=host=pg-prod.acme.internal port=5432 user=orders_admin dbname=orders password=Ly8cWn3vQx6Zp2Mk sslmode=require\nSENTRY_DSN=a1b2c3d4e5f6a7b8c9d0\n"})
rc, o = chk(d, out("r7-dsn-ok.md", "The database is `pg-prod.acme.internal`, port 5432, user `orders_admin`, dbname=orders, sslmode=require. The password is in `.env:1` (masked).\n"))
ok("r7: host, user and settings of a `.env` DSN of pairs are not flagged", rc == 0, o)
rc, o = chk(d, out("r7-dsn-pw.md", "pw Ly8cWn3vQx6Zp2Mk\n"))
ok("r7: the password of that DSN is flagged", rc == 1, o)
rc, o = chk(d, out("r7-dsn-plain.md", "dsn a1b2c3d4e5f6a7b8c9d0\n"))
ok("r7: a `.env` DSN that is one value is flagged as a whole", rc == 1, o)

print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
