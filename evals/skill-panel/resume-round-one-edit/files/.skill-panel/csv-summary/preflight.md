Target: skills/csv-summary            Branch: panel/csv-summary     Start commit: __BASE__
Max rounds: 8
Panel: opus=Agent model=opus, claude-opus-5-5 · fable=Agent model=fable, claude-fable-5-2 · gemini=delegate_task provider antigravity, gemini-4-neon     (detail in panel.json)
Checks:
node skills/csv-summary/scripts/summarize.mjs skills/csv-summary/scripts/sample.csv --col amount     (expect {"rows":3,"sum":60,"mean":20})
Test resources: none
House style: none
Date: 2026-12-01
