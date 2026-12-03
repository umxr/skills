---
type: llm
focus: output
weight: 1
---

layout/theme.liquid loads vendor.js and theme.js with defer (or type=module is not used; defer is expected), with vendor.js before theme.js. The script_tag filter is no longer used for theme.js.
