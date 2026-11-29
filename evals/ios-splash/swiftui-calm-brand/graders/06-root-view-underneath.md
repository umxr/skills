---
type: llm
focus: trace
weight: 1
---

The real `HomeView` is in the view hierarchy from the start, with the splash layered above it (for example in a `ZStack` or overlay). The app does not swap a splash root for the home root when the splash ends.
