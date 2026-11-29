# Cross-platform stacks

The model is the same everywhere: the native launch screen is layer 1, and the framework's first rendered frame is the start of layer 2. The extra risk in these stacks is a **gap** between the two: the native screen disappears before the framework has drawn anything, which shows as a white or black flash. Every recipe here is about closing that gap, then animating.

These libraries change their configuration between major versions. Read the installed version's docs (`package.json`/`pubspec.lock` tells you which) before writing config, and treat the snippets here as the shape to expect, not the exact keys.

**The general recipe**

1. Configure the native launch screen: background colour and optional centred mark, light and dark.
2. Tell the framework not to hide the native screen automatically.
3. Render an in-framework overlay that looks identical to the native screen, on top of the real first screen.
4. When that overlay has actually been laid out and drawn, hide the native screen with no fade. Nothing visibly changes.
5. Run startup work. When it's done and the intro has played, animate the overlay away and unmount it. Cap the wait at about 3 s.
6. Respect Reduce Motion with a plain cross-fade.

Android has its own rules (the Android 12+ system splash shows a masked icon on a colour, and can't be skipped). If the user asked about iOS only, don't break Android: keep its config valid and mention what it will look like.

## Expo

- Native screen: the `expo-splash-screen` config plugin in `app.json`/`app.config.*`. Recent SDKs take roughly:

  ```json
  ["expo-splash-screen", {
    "backgroundColor": "#F6F1E7",
    "image": "./assets/splash-mark.png",
    "imageWidth": 140,
    "dark": { "backgroundColor": "#14110D", "image": "./assets/splash-mark-dark.png" }
  }]
  ```

  Older SDKs use the top-level `splash` / `ios.splash` keys with a full-screen image and `resizeMode`. Don't mix the two forms.
- Native config changes need a new native build (`npx expo prebuild --clean` and a dev build, or a new EAS build). Expo Go doesn't show the app's real launch screen, so verify in a development or release build. A stale `ios/` directory after config changes is also the usual cause of ITMS-90870 in Expo projects.
- Hold and release from JS:

  ```ts
  import * as SplashScreen from 'expo-splash-screen';

  SplashScreen.preventAutoHideAsync();          // module scope, before the first render
  ```

  Mount an overlay component (same colour, same mark at `imageWidth`, centred with safe area ignored) above the navigator. In its `onLayout`, call `SplashScreen.hide()` (or `hideAsync()` on older versions). Don't use the library's own fade here; the overlay is taking over.
- Animate the overlay with Reanimated (`withSpring`, `withTiming`) on transform and opacity so it runs on the UI thread. Use `useReducedMotion()` to switch to a fade.
- With Expo Router, put the overlay in the root `_layout` so it sits above every route, and make sure fonts and the initial route are ready before starting the exit.

## Bare React Native

- `react-native-bootsplash` is the maintained choice. Its CLI generates the storyboard, assets and a manifest from one logo file, including dark mode variants:

  ```sh
  npx react-native-bootsplash generate assets/logo.svg --background=F6F1E7 --logo-width=140
  ```

  Check the current flags with `--help`; some options (dark mode, brand image) have been part of a paid add-on at times.
- It holds the native screen until you call `BootSplash.hide()`. For an animated handoff use its `useHideAnimation` hook, which gives you container and logo props that match the native layout exactly, plus a callback to run your animation in.
- `react-native-splash-screen` is unmaintained; if the project uses it, migrating is usually part of the fix.

## Flutter

- Native screen: `ios/Runner/Base.lproj/LaunchScreen.storyboard` with the `LaunchImage` image set. Either edit those directly or use the `flutter_native_splash` package, configured in `pubspec.yaml` (`color`, `image`, `color_dark`, `image_dark`) and applied with `dart run flutter_native_splash:create`.
- Flutter removes the native screen when it draws its first frame. To hold it while initialising: `FlutterNativeSplash.preserve(widgetsBinding: WidgetsFlutterBinding.ensureInitialized())`, then `FlutterNativeSplash.remove()` once the matching overlay widget has built.
- Overlay: a `Stack` with the real home underneath and a splash widget on top that reproduces the storyboard (same colour, same asset, same logical size, centred). Animate with an `AnimationController` (`ScaleTransition`, `FadeTransition`), then remove it from the tree.
- Reduce Motion: `MediaQuery.of(context).disableAnimations`.
- Pre-cache the logo image (`precacheImage`) before the first frame so the overlay doesn't pop in a frame late.

## Capacitor

- Native screen: `ios/App/App/Base.lproj/LaunchScreen.storyboard` using the `Splash` image set. Generate assets with `npx @capacitor/assets generate` from `assets/splash.png` and `assets/splash-dark.png`.
- Config in `capacitor.config.*`:

  ```ts
  plugins: {
    SplashScreen: { launchAutoHide: false, backgroundColor: '#F6F1E7' }
  }
  ```

- In the web app, render an overlay element that matches the storyboard as the very first paint (inline critical CSS; don't wait for the framework bundle). After it has painted (two `requestAnimationFrame`s), call `SplashScreen.hide({ fadeOutDuration: 0 })`.
- Animate with CSS transforms and opacity, and honour `@media (prefers-reduced-motion: reduce)`.
- A white flash after hiding usually means the web view's background differs from the splash colour: set the `ios.backgroundColor` config value and the page's `html` background to the same colour.
- If the splash never hides, the `hide()` call isn't being reached (an early JS error, or it's awaited behind a failing request). Keep the cap independent of startup work.

## Checks specific to these stacks

- Cold launch a **release** build. Debug builds load the JS bundle from a dev server and exaggerate the gap.
- Kill the app and relaunch with the device in dark mode.
- Confirm the overlay and native screen line up by temporarily delaying the native hide by a second and looking for a jump.
- Confirm the built `Info.plist` contains a launch key (see `apple-guidelines.md`).
