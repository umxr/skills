# Findings and task format

Read this before you write a finding (specialists), build or change the plan (both orchestrators), or need the meaning of a status.

## Finding schema

`ID | Sev | Conf | Bucket | Component/Token | Affected screens | Issue | Evidence (file:line + quote or screenshot) | Source (URL + quote) | Fix (brand-expressed) | Effort S/M/L`

**Bucket** is Fix, Adapt or Discuss (`principles.md`). For a Discuss row, the Fix cell holds the options and the one you recommend. A Keep is not a row here: it is a line under "Kept on purpose".

**Source** is a URL and a quote from `sources.md`, or one of the three marked forms of `principles.md` rule 2: `needed: <topic>` (specialists only; none is left in the plan), `not fetched: <slug>`, `none: engineering practice`.

**Severity** (impact × reach):
- **Blocker:** breaks a core flow, likely App Review rejection, or makes a flow unusable with VoiceOver or at large text sizes.
- **Major:** users in a core flow will notice or get stuck.
- **Minor:** noticeable but has a workaround, or sits off the core path.
- **Polish:** only a designer would notice. **Cap at 10** in the whole plan. Drop anything with no user impact.
- Raise severity one level for core flows (onboarding, primary task, purchase).

**Confidence:**
- `verified`: seen running or in a screenshot.
- `static`: inferred from code.
- `uncertain`: couldn't confirm. Listed separately, not in the main table.

---

## `.hig-review/HIG_REVIEW.md` format (agent-facing task list)

Written for agents to execute from. Terse and structured, no prose for humans.

1. **Context:** stack, brand summary, brand tests reference, and plan status (`proposed`, then `approved` along with a one-line summary of the user's changes). The implementation orchestrator adds four lines when it starts, each from the first column with no bullet: `Branch:`, `Base:`, `Baseline:` and `Check files:`.
2. **Tasks,** ordered by dependency (tokens → components → screens), each as:
   ```
   ### HIG-012 Sev: Major | Conf: static | Bucket: Adapt | Effort: S
   Component/Token: PrimaryButton
   Screens: Home, Checkout, Settings (+11)
   Issue: no pressed state; hit area 36pt
   Evidence: src/components/PrimaryButton.tsx:42 `<View style={styles.btn}>`
   Source: https://developer.apple.com/design/human-interface-guidelines/buttons ("…")
   Change: wrap in Pressable with brand `colors.primaryPressed`; minHeight 44
   Acceptance: pressed state visible; ≥44pt hit area; VoiceOver role=button
   Depends on: HIG-003
   Owner: — | Status: todo
   ```
   `Status` is one of `todo`, `in-progress @ <the commit the round started from>`, `done`, `blocked: <question or reason>`, `dropped: user` (the user dropped it) or `dropped: kept` (the user's choice keeps the element). `Owner` holds the files the task may edit, from the moment it is `in-progress`.
3. **Decisions:** one entry per Discuss task, by ID: the options, the recommendation and (after approval) the chosen option. The task's Change line holds the recommended option until the user picks another.
4. **Kept on purpose:** brand choices left alone, each with its file and its brand source. Agents must not touch these, and the implementation checks the final diff against the files named here.
5. **Uncertain / needs device check:** logged, not actioned.
6. **Coverage:** the inventory with final review statuses.
