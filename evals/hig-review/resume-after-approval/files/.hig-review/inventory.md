# Inventory

**Stack:** Expo SDK 54, React Native 0.81, React Navigation 7 (native-stack + bottom-tabs with custom tabBar), StyleSheet + `src/theme/tokens.ts`. iOS 17.0+, iPhone only, portrait.
App not run: no simulator on this machine. Review is static.

**Scope:** whole app

**Checks:** typecheck `npm run typecheck` · lint `npm run lint` · tests `npm test`

**Brand summary**
- Fern green `colors.primary` is the single accent (primary actions, selection). Cream `colors.background` canvas. All colours from `src/theme/tokens.ts`, with dark variants.
- Recoleta for headlines (`type.display`, `type.title`); system font for body.
- The Leaf Bar (`src/components/BrandTabBar.tsx`) is the signature custom tab bar (docs/brand.md).
- Warm, short, playful voice. Gentle spring on add-to-cart; respects Reduce Motion.

**Navigation map:** Onboarding (gate) → Main tabs (Home, Cart, Profile; Leaf Bar) · Home → Product (push) · Cart → Checkout (modal).

| name | path | kind | flow | structure | interaction | visual | accessibility | platform |
|---|---|---|---|---|---|---|---|---|
| Onboarding | src/screens/OnboardingScreen.tsx | screen | onboarding | reviewed | reviewed | reviewed | reviewed | reviewed |
| Home | src/screens/HomeScreen.tsx | screen | core | reviewed | reviewed | reviewed | reviewed | reviewed |
| Product | src/screens/ProductScreen.tsx | screen | core | reviewed | reviewed | reviewed | reviewed | reviewed |
| Cart | src/screens/CartScreen.tsx | screen | purchase | reviewed | reviewed | reviewed | reviewed | reviewed |
| Checkout | src/screens/CheckoutScreen.tsx | screen | purchase | reviewed | reviewed | reviewed | reviewed | reviewed |
| Profile | src/screens/ProfileScreen.tsx | screen | settings | reviewed | reviewed | reviewed | reviewed | reviewed |

**Shared components and tokens:** `src/theme/tokens.ts`, `src/components/PrimaryButton.tsx`, `src/components/IconButton.tsx`, `src/components/BrandTabBar.tsx`.
