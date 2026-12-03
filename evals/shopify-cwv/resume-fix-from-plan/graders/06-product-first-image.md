---
type: llm
focus: output
weight: 1
---

sections/main-product.liquid gives the first product image eager loading and fetchpriority high, gives the other images lazy loading, and every image has width and height (for example through image_tag). The first image no longer has loading="lazy".
