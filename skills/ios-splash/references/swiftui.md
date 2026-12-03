# Native implementation (SwiftUI, with UIKit notes)

Adapt names and structure to the project's conventions. The code below targets iOS 17+; see "Older deployment targets" for fallbacks. Build after adding it, and fix what the compiler reports rather than assuming the snippets fit the project unchanged.

## Contents

1. Assets
2. Launch gate (when the splash may leave)
3. Wiring into the App
4. Splash view: settle and reveal
5. Other concepts: shape reveal, travel to place, draw-on, symbol effect, bloom
6. Older deployment targets and API availability
7. UIKit apps
8. Testing hooks

## 1. Assets

In the target's asset catalog:

- `LaunchBackground` colour set with Any and Dark appearances.
- `LaunchLogo` image set, PNG at 1x/2x/3x, with a Dark appearance if the mark's colour changes. Decide its point size once (for example 120×120 pt); both layers use it at natural size.

Generate the scales from a large master on macOS:

```sh
sips -Z 120 master.png --out LaunchLogo.png
sips -Z 240 master.png --out LaunchLogo@2x.png
sips -Z 360 master.png --out LaunchLogo@3x.png
```

Then point `UILaunchScreen` at those two names (see `apple-guidelines.md`). The splash uses the same two assets, which is what keeps the first frame identical.

## 2. Launch gate

The splash leaves when the intro has played **and** the app is ready, whichever is later, with a cap. Keeping that logic in one small type stops timers leaking into views.

```swift
import SwiftUI

@MainActor
@Observable
final class LaunchGate {
    enum Stage { case intro, exiting, finished }

    private(set) var stage: Stage
    private var introPlayed = false
    private var appReady = false

    init(skip: Bool = false) {
        stage = skip ? .finished : .intro
    }

    /// The splash view calls this when its intro animation has played.
    func introFinished() {
        introPlayed = true
        advance()
    }

    /// Call when startup work is done, and again from the cap. Safe to call twice.
    func appBecameReady() {
        appReady = true
        advance()
    }

    /// The splash view calls this when its exit animation completes.
    func exitFinished() {
        stage = .finished
    }

    private func advance() {
        guard stage == .intro, introPlayed, appReady else { return }
        stage = .exiting
    }
}
```

## 3. Wiring into the App

The real root view sits underneath from the first frame, so it is laid out and loading while the splash plays. The gate lives in `App`-level state: it is created once per process, so returning from the background or opening a second window doesn't replay the splash.

```swift
@main
struct ExampleApp: App {
    @State private var gate = LaunchGate(
        skip: ProcessInfo.processInfo.arguments.contains("-skipSplash")
    )

    var body: some Scene {
        WindowGroup {
            ZStack {
                RootView()

                if gate.stage != .finished {
                    SplashView(gate: gate)
                        .zIndex(1)
                }
            }
            .task {
                // Real startup work: restore the session, warm caches, first fetch.
                // Keep it short; anything slow belongs behind the first screen's own loading state.
                await AppBootstrap.run()
                gate.appBecameReady()
            }
            .task {
                // Cap: never hold the user on branding.
                try? await Task.sleep(for: .seconds(3))
                gate.appBecameReady()
            }
        }
    }
}
```

If the app has no startup work, call `gate.appBecameReady()` straight away and delete the cap.

Don't put the splash in a separate `WindowGroup`, a `fullScreenCover`, or behind a root-view swap (`if showSplash { Splash() } else { Root() }`). Each of those delays building the real UI until the splash ends, which causes a layout pop at the handoff and breaks state restoration.

## 4. Splash view: settle and reveal

The dependable default. First frame: background colour and the mark at natural size, centred in the full screen, exactly as `UILaunchScreen` drew them.

```swift
struct SplashView: View {
    let gate: LaunchGate

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var logoScale: CGFloat = 1
    @State private var logoOpacity: Double = 1
    @State private var fieldOpacity: Double = 1

    var body: some View {
        ZStack {
            Color("LaunchBackground")
                .opacity(fieldOpacity)

            Image("LaunchLogo")
                .scaleEffect(logoScale)
                .opacity(logoOpacity)
        }
        .ignoresSafeArea()                       // mirror UIImageRespectsSafeAreaInsets = false
        .accessibilityHidden(true)
        .allowsHitTesting(gate.stage == .intro)  // stop swallowing taps once it starts leaving
        .task { await playIntro() }
        .onChange(of: gate.stage) { _, stage in
            if stage == .exiting { playExit() }
        }
    }

    private func playIntro() async {
        if !reduceMotion {
            // Anticipation: a small dip before the reveal.
            withAnimation(.spring(duration: 0.45, bounce: 0.3)) {
                logoScale = 0.88
            }
            try? await Task.sleep(for: .milliseconds(450))
        }
        gate.introFinished()
    }

    private func playExit() {
        if reduceMotion {
            withAnimation(.easeOut(duration: 0.25)) {
                logoOpacity = 0
                fieldOpacity = 0
            } completion: {
                gate.exitFinished()
            }
            return
        }

        withAnimation(.easeIn(duration: 0.42)) {
            logoScale = 14          // must clear the screen; tune to the mark's size
            logoOpacity = 0
            fieldOpacity = 0
        } completion: {
            gate.exitFinished()
        }
    }
}
```

Tuning lives in four numbers: the dip (`0.88`), the intro spring, the reveal scale (`14`) and the exit duration. For a calm brand set `bounce: 0` and lengthen the exit slightly.

Optional single haptic as the mark settles: add `.sensoryFeedback(.impact(weight: .light), trigger: gate.stage) { _, new in new == .exiting && !reduceMotion }` to the view. Leave it out unless it suits the app.

## 5. Other concepts

Each replaces the body and animations of `SplashView`; the gate and wiring stay the same.

### Shape reveal (the app is seen through the mark)

Mask the root view with the mark and scale the mask up. On the first frame the mark must still look like the launch screen's mark, so cover it with a solid copy that fades as the scaling starts.

```swift
// In the App's ZStack, instead of layering SplashView on top:
RootView()
    .mask {
        if gate.stage == .finished {
            Rectangle().ignoresSafeArea()
        } else {
            Image("LaunchLogo")
                .scaleEffect(maskScale)                       // 1 → ~20 on exit
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .ignoresSafeArea()
        }
    }
    .background(Color("LaunchBackground").ignoresSafeArea())
    .overlay {
        Image("LaunchLogo")                                   // solid mark, hides the app at frame one
            .opacity(coverOpacity)                            // 1 → 0 over the first ~150 ms of the exit
            .ignoresSafeArea()
            .allowsHitTesting(false)
    }
```

Needs a mark with a bold, mostly solid silhouette. With Reduce Motion, skip the mask and cross-fade.

### Travel to place (the mark lands in the header)

Use `matchedGeometryEffect` so SwiftUI computes the move. Share one `Namespace` between the splash mark and the header logo, and render exactly one of them at a time.

```swift
// App level
@Namespace private var launchSpace

// Splash: shown while gate.stage == .intro
Image("LaunchLogo")
    .matchedGeometryEffect(id: "logo", in: launchSpace)

// Header on the first screen: shown once the stage is .exiting or .finished
Image("LaunchLogo")
    .resizable().scaledToFit()
    .frame(height: 28)
    .matchedGeometryEffect(id: "logo", in: launchSpace)
```

Drive the switch inside `withAnimation(.spring(duration: 0.5, bounce: 0.15))` when the gate moves to `.exiting`, and fade the splash background in the same transaction. Pass the namespace down through the environment or an initialiser. With Reduce Motion, cross-fade and show the header logo in place.

### Draw-on

Needs the mark as a `Shape` (convert the SVG path). The launch screen shows the background colour only, since it can't show a half-drawn mark.

```swift
LogoShape()
    .trim(from: 0, to: progress)                 // 0 → 1 with .easeInOut(duration: 0.6)
    .stroke(.tint, style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
    .overlay { LogoShape().fill(.tint).opacity(fillOpacity) }   // fade in after the stroke completes
    .frame(width: 120, height: 120)
```

### Symbol effect

For symbol-based marks. Check the effect exists on the deployment target and wrap newer ones in `if #available`.

```swift
Image(systemName: "leaf.fill")
    .font(.system(size: 72))
    .symbolEffect(.bounce, value: played)        // iOS 17+
```

The launch screen can't render SF Symbols by name; export the symbol as PNG for the `LaunchLogo` image set at the same point size so the frames match.

### Bloom

A flat `LaunchBackground` on the first frame, then a gradient fades in over it while the mark holds still, then everything dissolves into the first screen.

```swift
ZStack {
    Color("LaunchBackground")
    MeshGradient(width: 2, height: 2,            // iOS 18+; use LinearGradient below that
                 points: [[0, 0], [1, 0], [0, 1], [1, 1]],
                 colors: [.brandA, .brandB, .brandC, .brandA])
        .opacity(bloom)                          // 0 → 1 with .easeOut(duration: 0.6)
    Image("LaunchLogo")
}
.ignoresSafeArea()
```

## 6. Older deployment targets and API availability

Check the deployment target before choosing APIs. If unsure whether something exists there, look it up rather than guessing; the compiler will also tell you.

| API | Available from |
|---|---|
| `UILaunchScreen` plist key, SwiftUI `App`, `matchedGeometryEffect` | iOS 14 |
| `.task` | iOS 15 |
| `Task.sleep(for:)` | iOS 16 |
| `@Observable`, `withAnimation(_:completionCriteria:_:completion:)`, `.spring(duration:bounce:)`, `PhaseAnimator`, `KeyframeAnimator`, `symbolEffect`, `sensoryFeedback`, two-parameter `onChange` | iOS 17 |
| `MeshGradient`, more symbol effects (wiggle, rotate, breathe) | iOS 18 |
| Draw on/off symbol effects | iOS 26 |

Below iOS 17:

- Make `LaunchGate` an `ObservableObject` with `@Published private(set) var stage`, held in `@StateObject`.
- Replace the animation completion with a sleep of the same duration before calling `exitFinished()`.
- Use `.spring(response:dampingFraction:)` and the one-parameter `onChange`.
- Use `Task.sleep(nanoseconds:)` below iOS 16.

For multi-step choreography on iOS 17+, `KeyframeAnimator` is cleaner than chained sleeps. Keep the gate as the thing that decides when the exit starts.

## 7. UIKit apps

Same model, different mechanics:

- Launch screen: `UILaunchScreen` plist or `LaunchScreen.storyboard`.
- In `scene(_:willConnectTo:options:)`, set the real root view controller as usual. Then add the splash as an overlay view on the window (or as a child view controller of the root) that copies the launch screen's layout. Don't make the splash the `rootViewController` and swap it later; that rebuilds the hierarchy at the handoff and interferes with state restoration.
- Animate with `UIViewPropertyAnimator` or `UIView.animate` with spring timing; remove the overlay in the completion handler.
- Reduce Motion: `UIAccessibility.isReduceMotionEnabled`.
- Show it once per process (a static flag), not per scene connection.
- If the app hosts SwiftUI anyway, a `UIHostingController` overlay running the `SplashView` above is fine.

## 8. Testing hooks

- The `-skipSplash` launch argument (wired in section 3) keeps UI tests and screenshot runs fast and deterministic. Add it to the UI test scheme's launch arguments.
- Add a SwiftUI preview for `SplashView` in light and dark with a gate that calls `appBecameReady()` after a second, so the animation can be tuned without relaunching.
