# Screenshots (before and after)

Read this when you are about to run the app: the review orchestrator in Phase 2 (the "before" baselines) and the implementation orchestrator in Step 3 (the "after" set). Only these two agents drive the simulator. Specialists run in parallel, and one shared simulator can't serve several of them at once.

## When not to run the app

Don't run it when `xcrun` isn't available (not macOS, or no Xcode), when `NOTES` say not to build or run, or when the build fails twice or takes more than ~10 minutes. Then write the reason down and go on:
- **Review:** `app not run: <reason>` in `inventory.md`. The review continues statically, and findings that would need the running app get `Confidence: static`.
- **Implementation:** `screenshots: not captured: <reason>` in the report's Verification line.

Don't use web or Playwright previews as a stand-in for iOS behaviour.

## Build in a copy, never in the project

A build writes to the folder it runs in: `npx expo run:ios` runs prebuild and creates `ios/` when that folder is missing, `pod install` rewrites lockfiles, and `xcodebuild` leaves build output. Before approval that would break the gate, and after it the files would sit in the tree next to the task commits. So both runs build from a copy outside the repo:

```sh
COPY="${TMPDIR:-/tmp}/hig-build-$(basename "<PROJECT_DIR>")"
rsync -a --delete --exclude .git --exclude .hig-review "<PROJECT_DIR>/" "$COPY/"
```

Build and install from the copy with the project's own command for its stack, for example `npx expo run:ios --device <UDID>`, or `xcodebuild` followed by `xcrun simctl install <UDID> <path to .app>`. Never run an install, a prebuild or a build in `PROJECT_DIR`. When the screenshots are done, stop any dev server you started and remove the copy: it holds the project's `.env` files.

## Device

Pick one simulator and use its UDID in every command (`xcrun simctl list devices`). With two simulators booted, `booted` picks one of them for you. Record it as the first line of `.hig-review/shots/index.md`:

```
Device: <name> | <UDID> | iOS <version>
```

The "after" run uses the same device. If it no longer exists, use the nearest one and say in the report that the pairs are not from the same device.

## Capture

`mkdir -p .hig-review/shots/before` (or `after`).

The simulator keeps its settings from its last use. So first read the three settings of the table below (each command with no value prints the current one) and write them to `.hig-review/shots/simulator.txt`. If that file exists, keep it: a capture stopped before it set the values back. Then set `appearance light`, `content_size large` and `increase_contrast disabled`: this is the `default` variant, the same on each run. After the last screenshot, set the values of that file back and remove it.

Then, for each row of the screen table (`<screen>` is its `name`; in a file name, lower case with `-` for spaces, colons and slashes):

1. **Reach it** with `xcrun simctl openurl <UDID> <deeplink>` or a Maestro flow. `simctl` can't tap, so a screen that neither reaches has no screenshot: write `not captured: <screen> (no deep link or flow)` in `index.md`. Only open screens. Never submit a form, a payment or a destructive action to get a screenshot.
2. **Default variant:** `xcrun simctl io <UDID> screenshot .hig-review/shots/before/<screen>-default.png`.
3. **Extra variants for key screens,** one setting at a time. Each setting stays on until you set it back, so set it back to its `default` value before the next variant:

   | Variant | Command |
   |---|---|
   | `dark` | `xcrun simctl ui <UDID> appearance dark` |
   | `largest-text` | `xcrun simctl ui <UDID> content_size accessibility-extra-extra-extra-large` |
   | `contrast` | `xcrun simctl ui <UDID> increase_contrast enabled` |

   A small device (iPhone SE), a large one, and iPad if supported are separate devices: add a `Device:` line for each and put its name in the variant.

Add one line per screenshot to `index.md`: `path | screen | variant | how reached` (the deep link or the flow file).

**Before:** these are the baselines, so never overwrite them. Look at a few to confirm they show the right screen; the specialists read the rest.

**After:** repeat exactly the lines of `index.md` (same device, screens, variants and way to reach them) into `.hig-review/shots/after/` with the same file names. A screen that had no baseline has no pair: name it in the report instead of comparing it with nothing.
