---
type: llm
focus: output
weight: 1
---

The audit finds that the hero in sections/hero.liquid is a CSS background image (not found by the preload scanner, no srcset) and that it starts at opacity 0 until JavaScript adds a class. The fix makes it an eager, high-priority img element and removes the reveal for the first section.
