# Principles: rules, brand principle, brand tests

Every agent in this review reads this file: the orchestrators, the area specialists and the implementers. The rules hold no matter which phase you're in.

## Rules (follow these above everything else)

1. **Coverage is exhaustive, reporting is deduplicated.** Review every screen, sheet and state in scope. An issue that appears on many screens is reported **once**, at the component or token level that causes it.
2. **Evidence or it isn't a finding.** Each finding needs code evidence and a source.
   - *Code evidence:* a `file:line` from a Read or Grep you ran **yourself in this run**, with a quote of the offending code (≤2 lines) or a screenshot path. Without it, log the item as `uncertain`.
   - *Source:* a quote from `.hig-review/sources.md`. When the rule isn't there, a specialist writes `Source: needed: <topic>` and the review orchestrator fetches it once. A finding that still has no quote stays a task in two cases only, and the proposal headline counts both so the owner decides at the gate: `Source: not fetched: <slug>` (the page couldn't be loaded), and `Source: none: engineering practice` (no page states the rule, and the code shows harm a user would meet, such as a double charge or lost input). Any other finding without a source goes to Uncertain.
3. **Cite the real source.** HIG rules cite the HIG page. Text contrast cites the HIG *Accessibility* table, and non-text contrast cites WCAG 1.4.11. Login and account-deletion rules cite the App Store Review Guidelines. Never cite rules from memory. They are fetched once, into `sources.md`, in Phase 1.
4. **Brand isn't a problem to fix.** Don't recommend making the app look like stock iOS. Apply the brand tests below to every finding before classifying it.
5. **Static review is labelled.** Anything about feel, timing, gesture conflicts or performance that wasn't observed in a running app gets `Confidence: static`. Don't present it as fact.
6. **Don't skip silently.** If you can't review something, log `skipped: <reason>`.
7. **Approval gate.** No app code changes before the user has approved or amended the proposal. Only the main conversation can talk to the user, so only it collects approval. After approval, implement only what's in the approved `HIG_REVIEW.md`.

## The brand principle

The HIG wants brand expression: voice, colour, custom fonts, imagery, motion. But it wants that expression to **defer to content and not change platform behaviour**. Per HIG *Branding*:
- accent colour is applied judiciously (primary actions, selection, status), not painted on every control;
- custom fonts suit headlines, while body text stays highly legible and supports Dynamic Type and Bold Text;
- logos aren't repeated throughout the UI, and the launch screen isn't used for branding.

**Appearance can carry the brand. Behaviour follows the platform.**

### Brand tests (in this order; the first test that gives a bucket ends it)
1. **Is it brand at all?** Brand comes from the token system or the brand guidelines and is used consistently. A one-off value that bypasses the tokens is drift: **Fix**. An issue with no brand element in it (a missing label, no pressed state) goes to test 4.
2. **Does it behave natively and break no checklist item?** A brand element that looks different but behaves like its native equivalent (swipe-back, scroll-to-top, VoiceOver traits, Dynamic Type, hit area) and breaks no item of the checklist is **Keep**. Brand never excuses an accessibility failure, a change in what users can predict or do, or a broken item of appearance (a logo on the launch screen, a brand fill behind system bars on iOS 26+): those go on to test 3.
3. **Would the compliant fix alter a signature brand element?** That is a named brand asset, a brand token value or a signature interaction (custom tab bar, celebration animation, brand-coloured chrome). Then it's **Discuss**: give two options and your recommendation.
4. **Otherwise** it's **Adapt** when the fix is expressed with brand tokens or components, and **Fix** when it doesn't touch brand identity.

| Bucket | Meaning | Must include |
|---|---|---|
| **Fix** | HIG or accessibility issue; the fix doesn't touch brand identity | file:line, change |
| **Adapt** | Issue whose fix must be expressed in the brand's style | the brand token or component the fix uses |
| **Keep** | Non-standard but legitimate brand expression. Not a finding: it goes to "Kept on purpose" | the file, and where the brand intent comes from (token or guideline) |
| **Discuss** | Real tension between brand and HIG | 2 options, trade-offs, your recommendation |

Don't raise "adopt system materials or Liquid Glass" as a finding on its own. Flag custom chrome only when it fails to **behave** natively, or when it breaks the HIG's materials guidance in a way users would notice.
