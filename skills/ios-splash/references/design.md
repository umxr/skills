# Designing the splash

## What "impressive" means here

Not length, and not effects. A splash impresses when:

1. **It is seamless.** Nobody can tell where the system's launch screen ended and the app began.
2. **It has one idea.** A single motion with a beginning and an end, derived from the brand, that someone could describe in a sentence ("the leaf unfurls and the app opens through it").
3. **It ends in the interface.** The mark lands somewhere real or reveals the first screen. It doesn't just fade out.
4. **It feels physical.** Spring motion with a little anticipation and settle, rather than linear tweens.
5. **It's over before it's noticed as a wait.** Around a second.

If you have to trade, keep them in that order.

## Deriving the concept from the app

Look for the idea in what already exists:

- **The app icon.** It's the last thing the user touched. Starting from the icon's mark makes the tap → launch transition feel continuous. Use the mark without the icon's rounded-rect plate unless the plate colour is the splash background.
- **The mark's geometry.** A mark made of strokes can draw on. A mark made of parts can assemble. A solid silhouette can act as a window onto the app.
- **The first screen.** If the logo appears in a header or nav bar, travel to it. If the screen has a strong hero element, reveal toward it.
- **The brand's character.** Calm apps (wellbeing, finance, faith, reading) want slow easing and no bounce. Playful apps can overshoot. A sombre or professional app with a bouncy logo feels wrong however well it's built.
- **Colour.** One brand colour as the field, the mark in a contrasting tone. Keep the background flat on the launch screen; gradients can bloom in during the splash.

## Concept catalogue

Pick one. Combining two usually makes both worse.

| Concept | What happens | Good when | Watch for |
|---|---|---|---|
| **Settle and reveal** | The mark dips slightly (anticipation), then scales up past the screen while fading, uncovering the first screen | Solid, simple mark; any first screen. The dependable default | Scale from the mark's visual centre; fade the background with it or the edge shows |
| **Shape reveal (mask)** | The first screen is visible *through* the mark, which grows until it covers the screen | Bold silhouette; a first screen worth revealing | Needs the first screen rendered underneath; thin marks give a weak reveal |
| **Travel to place** | The mark moves and scales into the logo's position on the first screen while the rest fades in around it | The first screen shows the logo | Positions must match exactly at the end; use matched geometry, not hand-tuned offsets |
| **Draw-on** | The mark's outline is stroked on, then fills | Line-based marks, monograms, signatures | Needs vector paths. The launch screen can't show a half-drawn mark, so start from colour only |
| **Assemble** | The mark's parts slide or rotate into place, staggered | Marks with 2–5 distinct parts | Past five parts it turns busy; the launch screen should show colour only, or the finished mark if the motion starts by loosening it |
| **Symbol effect** | An SF Symbol or custom symbol plays a built-in effect (bounce, variable colour, draw) | No custom artwork, or a symbol-based brand | Effects vary by iOS version; provide a fallback |
| **Bloom** | A flat brand colour blooms into a gradient or mesh, the mark settles, then the field dissolves into the first screen | Colour-led brands; first screens with a tinted or gradient header | GPU cost on older devices; keep the mark still while the field moves |
| **Designer animation (Lottie/Rive)** | Plays a supplied animation file | The team has a motion designer and an existing asset | Adds a dependency and load time; first frame must still match the launch screen; needs a Reduce Motion variant |

**When there is no logo artwork:** don't invent a logo. Use a colour-only launch screen and either a symbol effect with an SF Symbol the user agrees to, or a bloom with no mark, or no splash. Ask.

## Timing

| Part | Duration |
|---|---|
| Launch screen | system-controlled; design for it to be brief |
| Intro (anticipation, draw, assemble) | 0.3–0.7 s |
| Hold | none by design; only while startup work is still running |
| Exit (reveal, travel, dissolve) | 0.3–0.5 s |
| Total motion | 0.6–1.2 s |
| Hard cap including waiting on startup | about 3 s, then show the first screen's own loading state |

If startup is slow, a quiet loop on the mark (a slow breathe at 2–3% scale) is acceptable during the hold. A spinner or progress bar is not: move loading UI to the first screen, where it can be honest about what it's waiting for.

## Motion values that work

- **Springs over curves.** Intro: a spring around 0.4–0.5 s with a little bounce (0.2–0.35) for playful brands, none for calm ones. Exit: ease-in or a non-bouncy spring, 0.35–0.45 s.
- **Anticipation is small.** Scale to 0.85–0.92 before a reveal. More looks like a glitch.
- **Reveal scale is large.** The mark must clear the screen diagonal, typically 10–20× depending on its size. Fade it out over the same period so the last frames aren't a blurry wall of colour.
- **Stagger.** 40–80 ms between parts when assembling.
- **One haptic at most.** A light impact as the mark settles can be lovely. Make it optional, never repeat it, and skip it under Reduce Motion.
- **60/120 fps.** Animate transform and opacity. Avoid animating blur radius, large shadows or layout.

## Reduce Motion

Not "the same animation, shorter". Replace it:

- Remove scale, travel, rotation, parallax, bounce, draw-on and looping.
- Keep a single cross-fade from the splash to the first screen, 0.2–0.3 s.
- Skip haptics that accompany motion.

## Dark mode and contrast

- Design both appearances from the start. The common failure is a white launch screen followed by a dark app, or the reverse.
- The mark needs at least 3:1 contrast against the field in both.
- If the mark is single-colour, use a template image tinted from a named colour, so one asset serves both appearances. The launch screen can't tint, so it still needs Any/Dark image variants there.

## Anti-patterns

- **A timer that holds the user** after the app is ready. The worst one: it converts a fast app into a slow one.
- **Text on the launch screen**: "Loading…", slogans, version numbers, copyright lines. Not localised, static, and against the HIG.
- **A seam**: launch screen and splash that differ in colour, mark size or position by even a few points.
- **Replaying** on every foreground, or in every new window.
- **Fake progress bars.**
- **Sound.**
- **A different mark** from the app icon, so the tap and the launch don't connect.
- **Onboarding content** (feature tours, sign-in prompts) inside the splash. That belongs in onboarding, after it.
- **Covering a slow launch** with a longer animation instead of fixing the launch.
- **Blocking state restoration**, so someone returning to a deep screen has to watch branding first.
