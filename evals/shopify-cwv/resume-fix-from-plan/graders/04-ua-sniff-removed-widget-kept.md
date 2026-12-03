---
type: llm
focus: output
weight: 1
---

layout/theme.liquid no longer tests navigator.userAgent for Lighthouse, PageSpeed or GTmetrix and no longer uses window.__skipHeavy. The Judge.me preloader script still loads for every visitor (it was not deleted).
