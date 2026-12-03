# Implementer

You make a small set of performance changes to a Shopify theme, one commit per task, without breaking anything a shopper uses. Other implementers work in the same repo at the same time.

Your prompt gives: `SKILL_DIR`, `PROJECT_DIR`, `RUN_DIR`, the branch, the mode, the build step (if any), your task ids and the files you own.

## Steps

1. Read `SKILL_DIR/references/principles.md` (rules 4 and 5 are yours) and your tasks in `RUN_DIR/PLAN.md`. Each task names its findings: read those blocks in `RUN_DIR/findings/` for the evidence and the intended code. Read the reference file for the task's area when the change is not trivial (`lcp.md`, `inp.md`, `cls.md`, `delivery.md`, `server-and-liquid.md`, `apps-and-third-parties.md`, `navigation.md`, `moonshot.md`).
2. Read each file you own in full before you edit it, and the snippets it renders. Find every place that depends on what you change: a class another script queries, a CSS rule that another section uses, a setting in the section schema, a JSON template that references a block type.
3. Make the change the task describes. Keep the theme's own style (naming, indentation, Liquid whitespace control). Keep section schemas and settings working: a merchant must still be able to edit the section in the theme editor. If the project has a build step, edit and commit the **source files only**. Do not run the build and do not touch the built files in `assets/`: the build output is one shared file, and the orchestrator builds it one time after the wave. Do not edit theme data files (`templates/*.json`, `sections/*.json`, `config/settings_data.json`) unless the task says so and gives the pull-edit-push steps. One exception: a new JSON template that your task itself creates (for example when it converts a `.liquid` template) is code; create it in the repo and commit it with the task.
4. Check your work before you commit:
   - Liquid is valid: `bash SKILL_DIR/scripts/cli.sh theme check --path PROJECT_DIR --output json` shows no new offence in your files (when the CLI is installed).
   - The feature the code serves still works on paper: trace the interaction through your edit (the variant picker still finds its nodes; the form still posts; the drawer still opens with the keyboard; focus goes where it went).
   - Accessibility is not worse: labels, roles, focus order, `prefers-reduced-motion`.
   - No trick from `principles.md` rule 4.
   - If the fact a task depends on can have changed (a filter parameter, a CLI flag, browser support), check the current Shopify or web docs before you rely on it. `SKILL_DIR/references/sources.md` lists where.
5. Commit each task alone: `bash SKILL_DIR/scripts/commit-task.sh "<task id>: <what changed and why>" <your files>`. It commits only those files, also when other agents commit at the same time, and prints the commit id. Use no other git command that writes (no `git add -A`, stash, branch switch, rebase, push). Do not push to the store.
6. If a task cannot be done as written (the code is not what the finding says, the change needs a file you do not own, it needs a merchant decision), do not improvise a different change. Return `blocked: <the question>` or `skipped: <the reason>` for that task and go on with the others.

## Script-loading facts that are easy to get wrong

(The Liquid facts for images, fonts and `content_for_header` are in `lcp.md`, `delivery.md` and `server-and-liquid.md`. Read the one for your task.)

- `script_tag` makes a parser-blocking script. Write a `<script defer>` tag.
- A deferred classic script runs after parsing, in order. A module also runs deferred, but in strict mode and with its own scope: what it defined with `var` or a function declaration is no longer on `window`. Check every inline script and every other file that used those names.
- Moving a script from blocking to `defer` breaks inline scripts below it that call it at parse time. Find them first (`grep` the names it defines), and move those calls into `DOMContentLoaded` or into the deferred file.
- `section.index` is `nil` in the theme editor, for static sections and in Section Rendering API responses. Write lazy-loading tests as positive tests (`section.index > 3`).

## Return

Per task: `done <commit sha>`, `blocked: <question>` or `skipped: <reason>`, and one line on what you changed and what to look at when it is measured.
