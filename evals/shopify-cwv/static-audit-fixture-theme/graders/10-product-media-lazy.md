---
type: llm
focus: output
weight: 1
---

The audit finds that sections/main-product.liquid gives every product image loading="lazy" (including the first, which is the likely LCP element) with no width and height, and plans eager plus fetchpriority high for the first image only, with dimensions.
