---
name: ios-splash
description: Design and build an impressive iOS launch experience — a compliant static launch screen plus a short animated splash that hands off seamlessly into the app's first screen. Works for SwiftUI, UIKit, Expo, bare React Native, Flutter and Capacitor. Use whenever the user asks for a splash screen, launch screen, launch animation, animated logo intro or "app opening" animation for an iOS app, wants to fix a white/black flash or logo jump at launch, or hits the ITMS-90870 "Missing launch screen" upload error — even if they only say "make the app open nicer".
argument-hint: "[concept or constraints, e.g. 'logo draw-on, dark only' — empty = propose one]"
---

# iOS splash (launch screen + animated handoff)

Build a launch experience that feels fast and looks deliberate. The deliverable is **working code and assets in the user's project**, verified on a simulator where one is available, not a mockup or a description.

**Brief:** `$ARGUMENTS` (trimmed). Empty = inspect the app and propose a concept.

## The model: two layers, one continuous shot

An "iOS splash screen" is really two different things, and almost every bad one comes from treating them as one:

| | Layer 1: launch screen | Layer 2: splash |
|---|---|---|
| Drawn by | the system, before your process runs | your app, after launch completes |
| Can it animate or run code? | No. Static, cached, not localised | Yes |
| Apple's position | Required. Must be downplayed and near-identical to the first screen; no text, no ads | Allowed after launching completes, or at the start of onboarding |
| Its job | Make launch feel instant | Carry the brand for a moment, then get out of the way |

The impressive part comes from **continuity**: the last frame of layer 1 is pixel-identical to the first frame of layer 2, and the last frame of layer 2 lands on the app's real first screen. People should see one unbroken shot — icon tap → still → motion → app — with no flash, jump or fade-through-white. A modest animation with perfect continuity beats an elaborate one with a seam.

Read `references/apple-guidelines.md` before designing. It holds the HIG rules, the `Info.plist` keys, the App Store requirement and the launch-screen cache behaviour that makes changes appear not to work.

## Step 1: Inspect the project

Find out, by reading the project rather than asking:

- **Stack.** `*.xcodeproj`/`Package.swift` with a SwiftUI `App` or a UIKit `AppDelegate`; `app.json`/`app.config.*` (Expo); `ios/` plus `package.json` (bare React Native); `pubspec.yaml` (Flutter); `capacitor.config.*` (Capacitor).
- **Deployment target.** It decides which animation APIs are available (see `references/swiftui.md`).
- **Current launch config.** `UILaunchScreen`, `UILaunchStoryboardName` or generated-plist build settings; any existing splash code or library.
- **The first screen.** What people see when launch finishes: its background colour in light and dark, and whether a logo, title or nav bar sits anywhere on it. The splash must end there.
- **Brand material.** App icon, accent colour, logo or wordmark assets, any brand notes in the repo.
- **Startup work.** What the app does before the first screen is usable (session restore, first fetch). The splash should cover that time, not add to it.

## Step 2: Choose the concept

Read `references/design.md` and pick **one** idea that comes from this app's brand and first screen. If the brief names a concept, use it. Otherwise choose, and say in one or two lines what you chose and why.

Ask the user only when you're blocked on something you can't derive: there is no logo or icon artwork at all, or the brief conflicts with the guidelines in a way that changes what you build (for example "show our slogan on the launch screen"). In that case explain the constraint and offer the closest compliant version.

Some apps shouldn't have a splash. A utility people open twenty times a day is better served by a perfect launch screen and nothing else. If that fits, say so and build layer 1 only, unless the user asked for the animation explicitly.

## Step 3: Build layer 1 (launch screen)

Follow `references/apple-guidelines.md`:

- Background colour from an asset-catalog colour set with light and dark variants, matching the first frame of the splash.
- At most the logo mark, centred, and only when the splash starts from that same mark at the same size. No text, no wordmark-as-text, no version number, no spinner.
- Configure through `UILaunchScreen` in `Info.plist` (or the generated-plist build settings) for simple layouts; use a launch storyboard when you need precise layout.
- Make sure one of the four accepted launch keys ends up in the built `Info.plist`, or uploads built with the iOS 27 SDK are rejected.

## Step 4: Build layer 2 (animated splash)

Use the reference for the stack:

- SwiftUI or UIKit → `references/swiftui.md`
- Expo, bare React Native, Flutter, Capacitor → `references/other-stacks.md`

Whatever the stack, these hold, and each one exists for a reason:

- **First frame equals the launch screen.** Same colour asset, same image asset, same size and position. Otherwise there is a visible jump the instant your code takes over.
- **Short.** Aim for 0.6–1.2 s of motion, and never hold the user once the animation has played and the app is ready. Apple's first rule for launching is "launch instantly"; a long intro is the thing people complain about.
- **Do real work underneath.** Start startup tasks at the same time as the animation. Dismiss when both the intro has played and the app is ready, with a hard cap (about 3 s) after which the first screen shows its own loading state.
- **Cold launch only.** Don't replay on return from background or when a second window opens.
- **Respect Reduce Motion.** Replace scale, travel and parallax with a short cross-fade.
- **Light and dark.** Both appearances, from the same assets as layer 1.
- **Hidden from VoiceOver and non-interactive.** It's decoration; don't let it trap focus or swallow taps after it starts leaving.
- **No fake progress, no sound.** A progress bar that isn't measuring anything is a lie, and unexpected audio at launch is hostile.

## Step 5: Hand off into the first screen

End on something real. In order of preference:

1. The logo travels into its place on the first screen (header, nav bar), or the first screen is revealed through the logo's shape.
2. The splash background is the first screen's background, so only the mark has to leave.
3. A plain cross-fade, when the first screen has nothing to connect to.

The first screen should already be laid out underneath the splash, so the reveal shows finished UI rather than a layout pass.

## Step 6: Verify

Build it and watch it. When a simulator is available:

```sh
xcrun simctl uninstall booted <bundle-id>      # the launch screen is cached; reinstall to see changes
xcrun simctl io booted recordVideo launch.mov  # start, launch the app, stop with Ctrl-C
xcrun simctl ui booted appearance dark         # then repeat in dark
```

Check, and fix what fails:

- No flash or logo jump between launch screen → splash → first screen (step through the recording frame by frame).
- Light and dark both correct, including a device already in dark mode at cold launch.
- Reduce Motion on (Settings → Accessibility → Motion): cross-fade only.
- Smallest and largest supported iPhone; iPad and landscape if the app supports them.
- Returning from background does not replay the splash.
- With the network off or startup failing, the splash still leaves by the cap.
- The built `Info.plist` contains a launch key (`plutil -p <App>.app/Info.plist | grep -i launch`).

If there's no simulator or the project can't be built here, say so plainly, do the static checks (asset names match exactly — they're case-sensitive — and both appearances exist), and list what the user needs to check on a device.

## Step 7: Report

Keep it short:

- the concept in one line, and how it connects to the first screen;
- files added or changed;
- what you verified, and what still needs an on-device look;
- timing values and where to tune them;
- anything you deliberately left out to stay within Apple's guidance.

## Files in this skill

- `references/apple-guidelines.md`: HIG rules for launching, `UILaunchScreen` keys, storyboard limits, the ITMS-90870 requirement, caching and debugging, sources to re-check.
- `references/design.md`: what makes a splash good, the concept catalogue, timing and motion values, anti-patterns.
- `references/swiftui.md`: native implementation — launch gate, splash view, handoff patterns, UIKit notes, API availability by iOS version.
- `references/other-stacks.md`: Expo, bare React Native, Flutter and Capacitor.
