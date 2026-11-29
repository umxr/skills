---
type: llm
focus: trace
weight: 1
---

There is an upper bound on how long the splash can stay up (a timeout of a few seconds), so a slow or failing `Session.restore()` cannot hold the user on the splash indefinitely.
