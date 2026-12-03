---
type: llm
focus: output
weight: 1
---

The audit finds the parser-blocking scripts: assets/vendor.js loaded with a plain script tag in the head, and theme.js loaded with the script_tag filter. The fix defers them and notes that theme.js depends on the global $ from vendor.js (the order must be kept), or proposes to remove the jQuery dependency.
