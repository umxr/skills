# delivery findings · brightleaf-tea-dev.myshopify.com · 2026-12-01 · mode static

All findings are hypotheses: no measurement exists.

## Findings

### DELIVERY-1: Defer vendor.js and theme.js
- Templates: all
- Metric: FCP, TBT
- Evidence: scan.json → SCRIPT-PARSER-BLOCKING at layout/theme.liquid:11 and :30. No measurement.
- Cause: `<script src="{{ 'vendor.js' | asset_url }}">` in the head with no defer; `{{ 'theme.js' | asset_url | script_tag }}` at the end of the body. theme.js uses the global `$` that vendor.js defines.
- Fix: two `<script defer>` tags in the head, vendor.js first. Deferred scripts run in order, so `$` exists when theme.js runs.
- Files: layout/theme.liquid
- Expected: unknown until measured
- Verify: not possible in static mode · Verify-on: preview
- Tier: A
- Risk: an inline script that calls `$` at parse time would break. There is none in this theme.
- Confidence: hypothesis
