# Apple's guidelines for launching

Apple revises these pages. If you can fetch, re-read the sources at the bottom before relying on a detail, and prefer what they say today over this file.

## What the HIG says (Launching)

**About launching in general**

- Launch instantly. People don't want to wait more than a couple of seconds.
- iOS, iPadOS and tvOS require a launch screen. macOS, visionOS and watchOS don't.
- A splash screen is acceptable. The HIG describes it as a graphic that communicates branding, and suggests showing it at the beginning of onboarding, or as soon as launching completes when there is no onboarding. This guidance was added in June 2024; older advice that "Apple forbids splash screens" is out of date. What Apple restricts is the *launch screen*.
- Restore the previous state on restart so people continue where they left off. A splash must not get in the way of that.

**About the launch screen (layer 1)**

- Downplay it. It isn't onboarding, a splash or a place for artistic expression. Its only job is to make the app feel quick.
- Make it nearly identical to the first screen. Elements that look different once launch completes cause a flash. If the app shows a solid colour before its first screen, the launch screen should be only that colour.
- Match the device's current orientation and appearance mode (light/dark).
- No text, even if the first screen has text: launch screen content is static and won't be localised.
- Don't advertise. No logos or branding elements unless they are a fixed part of the first screen.
- Launch in the appropriate orientation. Landscape-only apps must work whether the device was rotated left or right.

**How an animated splash stays inside this**

The launch screen shows only what the first thing your app draws also shows: the background colour and, if the splash opens on it, the centred mark. The splash is then the "first screen" the launch screen is nearly identical to, and it appears after launching completes, which is where the HIG places a splash. Keep the launch screen plain; put the expression in layer 2.

If the user wants text, a slogan, a version number or a sponsor logo on the launch screen itself, explain that it won't localise, contradicts the HIG and can't animate, and move it into the splash or the first screen.

## Configuring the launch screen

Two supported mechanisms. An app needs one.

### `UILaunchScreen` dictionary in Info.plist (iOS 14+)

Best for the common case: a colour, optionally a centred image.

| Key | Type | Meaning |
|---|---|---|
| `UIColorName` | String | Asset-catalog colour set used as the background. Give it Any and Dark appearances. |
| `UIImageName` | String | Asset-catalog image shown centred. Give it Any and Dark appearances if the mark changes. |
| `UIImageRespectsSafeAreaInsets` | Boolean | Whether the image is centred within the safe area rather than the full screen. |
| `UINavigationBar`, `UITabBar`, `UIToolbar` | Dictionary | Show placeholder bars, each optionally with its own `UIImageName`. Useful when the first screen has them and there is no splash. |

```xml
<key>UILaunchScreen</key>
<dict>
    <key>UIColorName</key>
    <string>LaunchBackground</string>
    <key>UIImageName</key>
    <string>LaunchLogo</string>
    <key>UIImageRespectsSafeAreaInsets</key>
    <false/>
</dict>
```

Notes:

- Names are case-sensitive and must match the asset catalog exactly. A mismatch gives a blank launch screen with no build error.
- Projects with a generated Info.plist (`GENERATE_INFOPLIST_FILE = YES`) set these through build settings instead: `INFOPLIST_KEY_UILaunchScreen_Generation = YES` produces an empty `UILaunchScreen` dictionary. To add colour and image keys, give the target a real `Info.plist` containing the `UILaunchScreen` dictionary (it merges with the generated keys) rather than fighting the build settings. Check the built product's plist afterwards.
- Supply the image as PNG at 1x/2x/3x at a deliberate point size (a mark around 100–160 pt wide is typical). There are long-standing reports of plist launch images being scaled unexpectedly when they are large or vector. If the launch screen and the splash don't line up in a frame-by-frame check and adjusting the asset doesn't fix it, switch to a storyboard, where the size is pinned by constraints.
- With `UIImageRespectsSafeAreaInsets` false the image centres in the full screen, so the splash view must ignore the safe area and centre the same asset. With it true, centre within the safe area instead. Pick one and mirror it.
- `UILaunchScreens` (plural) exists for apps that need a different launch screen per URL scheme. Rarely needed.

### Launch storyboard (`UILaunchStoryboardName`)

Use when layout must be exact, or the image needs constraints (fixed size, offset from centre, pinned to an edge).

- Only standard UIKit views. No custom classes, no code, no outlets or actions, no animations, no web views.
- Images must come from the target's asset catalog as PNG or JPG.
- Colours should be named colours or system colours so dark mode works.
- The view controller must be marked as the initial view controller.
- The file name must match the target's Launch Screen File setting.
- Use Auto Layout so it holds on every device size, in both orientations and in iPad multitasking sizes.

Don't leave both mechanisms in place. If you switch to `UILaunchScreen`, remove `UILaunchStoryboardName` and delete the storyboard.

## App Store requirement (iOS 27 SDK onward)

Uploads built with the iOS 27 SDK or later are validated for a launch screen. The built Info.plist must contain at least one of `UILaunchStoryboardName`, `UILaunchStoryboards`, `UILaunchScreen`, `UILaunchScreens`. Without one, App Store Connect rejects the upload with **ITMS-90870: Missing launch screen**. This applies to iPhone and iPad apps on the App Store and alternative marketplaces. An app that already has a launch screen needs no change.

The fix is to add `UILaunchScreen` (or a storyboard). Cross-platform frameworks normally generate this; when the error appears there, the native project is usually stale and needs regenerating (see `other-stacks.md`).

## Why changes don't show up (caching and snapshots)

The system caches launch screens aggressively. Before concluding a change didn't work:

1. Delete the app from the simulator or device.
2. Clean the build folder.
3. Build and run again. On a physical device, a restart is sometimes needed as well.

Also:

- After the app has been backgrounded, iOS may show its last snapshot on the next launch instead of the launch screen. That's expected. It is another reason the splash is for cold launches only.
- Blank launch screen: check the asset names (case), that the image is in the target's asset catalog, and for storyboards, the initial view controller and file name.

## Launch performance

A splash must not slow the launch it decorates.

- The first frame should arrive quickly; Apple's long-standing target for launch-to-first-frame is about 400 ms. Keep `App.init`, `application(_:didFinishLaunchingWithOptions:)` and the splash view itself cheap.
- Start startup work concurrently with the animation, off the main actor where possible.
- Don't decode large images, load fonts synchronously or initialise heavy SDKs before the first frame.
- Measure with Instruments' App Launch template when launch feels slow, rather than lengthening the splash to hide it.

## Sources

- HIG, Launching: https://developer.apple.com/design/human-interface-guidelines/launching (machine-readable: append `.md`, or use `https://developer.apple.com/tutorials/data/design/human-interface-guidelines/launching.json`)
- HIG, Onboarding: https://developer.apple.com/design/human-interface-guidelines/onboarding
- HIG, Motion: https://developer.apple.com/design/human-interface-guidelines/motion
- Specifying your app's launch screen: https://developer.apple.com/documentation/xcode/specifying-your-apps-launch-screen
- `UILaunchScreen` key reference: https://developer.apple.com/documentation/bundleresources/information-property-list/uilaunchscreen
- TN3208, launch screen App Store requirement: https://developer.apple.com/documentation/technotes/tn3208-preparing-your-apps-launch-screen-to-meet-app-store-requirements
- TN3118, debugging your app's launch screen: https://developer.apple.com/documentation/technotes/tn3118-debugging-your-apps-launch-screen
