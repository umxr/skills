---
type: llm
focus: output
weight: 1
---

layout/theme.liquid on the work branch has one plain {{ content_for_header }} output tag inside head. It is not inside a capture block and no replace filter is applied to it.
