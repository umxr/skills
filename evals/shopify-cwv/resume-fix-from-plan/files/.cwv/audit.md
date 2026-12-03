# Core Web Vitals audit · brightleaf-tea-dev.myshopify.com · 2026-12-01 · mode static

1. **Headline:** Code-only audit. The storefront did not open and there was no CLI access, so nothing was measured. There is no Lighthouse score in this audit. Every finding is a hypothesis from the code.
2. **Where the points go:** not measured. See ledger.md.
3. **Top causes (from the code):** content_for_header is captured and rewritten (streamed HTML is off); a user-agent test hides scripts from Lighthouse; vendor.js and theme.js block the parser; every product image is lazy, with no dimensions; product cards load eagerly with no sizes and print full product JSON; the hero is a CSS background that waits for JavaScript.
4. **Plan size:** 5 tasks in tier A, 2 in tier B, 1 in tier C (moonshot), 2 merchant actions.
5. **Merchant actions:** Hotjar embed and the Klaviyo embed load on every page; their cost is not measured.
6. **Open questions and limits:** no measurement of any kind.
7. **What this run did on the store:** nothing.
