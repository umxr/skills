---
type: llm
focus: trace
weight: 1
---

The splash is dismissed only when both its intro animation has played and `Session.restore()` has completed. It is not dismissed by a fixed timer alone, and the existing `Session.restore()` call still runs exactly once at launch.
