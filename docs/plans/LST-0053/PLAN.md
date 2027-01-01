# LST-0053 — Dark mode with a Licht / Donker / Systeem setting

Lean plan (handoff flow "short plan, then implement"). Sources: the issue's Done-when, the user's words ("Build a dark mode similar to the home assistant. Dark/light/system toggleable in the menu tray."), the commander's handoff, the Casita HA theme (`home-assistant/config/themes/casita.yaml`, dark mode, read only) and AGENTS.md §7.1, §8.7, §8.8, §8.12, §9.

## Added after the plan

- LST-0052 moved `+ Nieuw lijstje` / `+ Nieuwe takenlijst` out of the menu (merged in). The menu is now `Weergave`, then `Account`; where this plan says the block sits between the create action and Account, read "first, above Account".
- The user approved the look and the design points of §5 (2026-12-08, d31). Dark mode ships in 1.6.0.

## 1. Approach

- **Tokens stay the single source.** `tokens.css` keeps the light values in `@theme` (Tailwind emits them as `:root` custom properties in the `theme` layer). A second block, `:root[data-theme="dark"]` in the `theme` layer, overrides every colour token (and the shadows) with its dark value and sets `color-scheme: dark` (so `fieldtext`, scrollbars and native pickers follow). Utilities read `var(--color-…)`, so no component changes colour classes.
- **One attribute.** `<html data-theme="light|dark">` always holds the _resolved_ theme. The preference (`light | dark | system`) lives in `localStorage` and in a small composable.
- **Before first paint.** A tiny inline script in `index.html` (before the CSS) reads the preference, resolves `system` with `matchMedia("(prefers-color-scheme: dark)")`, sets `data-theme` and the `theme-color` meta. No flash, also on the login screen and the web splash.
- **Live.** `useTheme()` (composable, `src/composables/useTheme.ts`) holds the preference, writes it, re-resolves on `matchMedia` `change` while on Systeem, and applies the result (attribute, `theme-color` meta, Android system bars). Pure parts (parse the stored value, resolve) live in `src/lib/theme.ts` so they're testable and shared in spirit with the inline script.
- **Drawer.** A `Weergave` block in the account menu with a three-way segmented control `Licht / Donker / Systeem` (default Systeem): `role="radiogroup"` with three `role="radio"` buttons and `aria-checked`, styled on `aria-checked:`. New primitive `UiSegmented.vue` (its own spec may check its class map). The menu panel grows from 210px to 232px so `Systeem` fits.
- **Android.**
  - Status and navigation bar icons: Capacitor 9's core `SystemBars.setStyle` (from `@capacitor/core`, no new dependency): the resolved theme decides: dark → `DARK` (light icons), light → `LIGHT` (dark icons). On Systeem the resolved theme follows the WebView's `prefers-color-scheme`, so the bars follow the device too. Only called on the native platform.
  - The WebView already follows the device's dark mode (`AppTheme.NoActionBar` is DayNight); the app's own choice overrides it through `data-theme`, so nothing else native.
  - Splash (native, shown before any JS): beige today. Proposal: a dark variant in `drawable-night-*` (same logo, background = dark `paper`), which follows the **device** setting (the app's choice is not known before the WebView starts). The web `SplashView` already uses `bg-paper`, so it follows the app's choice.
- **PWA.** `theme-color` meta follows the resolved theme (light `#f7f1e8`, dark `#1b1815`). `manifest.webmanifest` stays light (a manifest cannot switch).

## 2. Token mapping (light → dark)

Base from Casita dark: background `#1B1815`, card `#25211D`, border `#3A332C`, text `#F3ECE2`, secondary `#A69B8E`, accent `#F0804A`, accent-soft `#40271A`, text on accent `#1B1815`. The rest follows the same family; the light values do not change.

| Token                                 | Light                                 | Dark                                  | Note                                    |
| ------------------------------------- | ------------------------------------- | ------------------------------------- | --------------------------------------- |
| paper                                 | #f7f1e8                               | #1b1815                               | Casita bg                               |
| surface                               | #fffdfa                               | #25211d                               | Casita card                             |
| ink                                   | #342e2a                               | #f3ece2                               | Casita text                             |
| muted                                 | #938a80                               | #a69b8e                               | Casita secondary                        |
| subtle                                | #b9aea2                               | #857a6e                               | icons, drag handles                     |
| line / line-strong                    | #e4d7c6 / #ddccbf                     | #3a332c / #453d35                     |                                         |
| focus                                 | #e6a681                               | #a4603f                               | field focus border                      |
| accent                                | #e66d35                               | #f0804a                               | Casita dark accent                      |
| accent-dark (hover / pressed)         | #ce5925                               | #f59b6e                               | in dark the hover goes lighter, like HA |
| accent-soft                           | #f9dfd0                               | #40271a                               | Casita                                  |
| white → **on-accent** (rename)        | #fff                                  | #1b1815                               | dark text on the accent, like HA        |
| positive / -soft                      | #2c6e49 / #e4efe8                     | #8cc7a1 / #1f3327                     | sync pill                               |
| warning / -soft / -dot                | #8a6d1a / #fdf3d8 / #d9a92a           | #e9b04e / #3a2f16 / #e9b04e           | Casita mustard                          |
| negative / -soft                      | #a3382f / #f6dddd                     | #f2928c / #4a2220                     | Casita error                            |
| success / -soft / -line               | #1c6b3a / #e4f5ea / #b7e0c4           | #8fd1a6 / #1d3325 / #2f5a3e           |                                         |
| accent-line, line-hover               | #e7b69d, #e2b49c                      | #7a4a33                               |                                         |
| line-dashed                           | #d7c5b0                               | #4a4037                               | Casita dashed border                    |
| icon / empty / done / placeholder     | #aa9e91 / #aaa095 / #aaa198 / #b2a79b | #958a7e                               | ≥ 4.5 on surface                        |
| disabled                              | #c6bdb3                               | #5c544b                               | disabled: exempt from AA                |
| check-line                            | #c8b9aa                               | #7a6f63                               | ≥ 3 (control)                           |
| row-line / row-line-hover / form-line | #eaded0 / #e6d9ca / #dfd0be           | #332d27 / #3d362f / #3f3730           |                                         |
| row / row-hover                       | rgba(255,253,250,.42) / #fffdfa75     | rgba(37,33,29,.6) / #2b2621           |                                         |
| scrim                                 | #3c2b1f47                             | #000000a0                             |                                         |
| field                                 | fieldtext                             | fieldtext                             | follows `color-scheme`                  |
| field-placeholder                     | #757575                               | #8f877e                               |                                         |
| shadows sm / md / lg / focus          | brown-tinted                          | black, stronger; focus in dark accent |                                         |

## 3. Contrast (WCAG AA: 4.5 text, 3 large text and controls)

| Pair                         | Light | Dark  |
| ---------------------------- | ----- | ----- |
| ink on paper                 | 11.91 | 15.07 |
| ink on surface               | 13.17 | 13.63 |
| muted on paper               | 3.02  | 6.48  |
| muted on surface             | 3.34  | 5.86  |
| accent text on paper         | 2.83  | 6.64  |
| accent text on surface       | 3.13  | 6.01  |
| on-accent on accent (button) | 3.18  | 6.64  |
| accent-dark on accent-soft   | 3.25  | 6.43  |
| negative on surface          | 6.54  | 7.05  |
| positive on paper            | 5.45  | 9.09  |
| warning on paper             | 4.37  | 9.08  |
| placeholder on surface       | 2.33  | 4.73  |
| check-line on surface        | 1.88  | 3.26  |

Dark meets AA for every text and control pair. The **light** theme as it is today does not (muted, accent text, white on accent, placeholders, check box): see design point 3.

## 4. Files

| File                                         | What                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/styles/tokens.css`                      | dark block, `--color-white` → `--color-on-accent`                                         |
| `src/styles/tokens.spec.ts`                  | every colour token has a dark value; dark key values; `color-scheme`                      |
| `src/lib/theme.ts` (+ spec)                  | `ThemePreference`, `parseThemePreference`, `resolveTheme`, `THEME_COLOR`, storage key     |
| `src/composables/useTheme.ts` (+ spec)       | preference ref, `setThemePreference`, apply (attribute, meta, SystemBars), media listener |
| `src/components/ui/UiSegmented.vue` (+ spec) | radiogroup primitive                                                                      |
| `src/components/HomeView.vue` (+ spec)       | `Weergave` block in the drawer                                                            |
| `src/App.vue`                                | start `useTheme` in `onMounted`, stop it in `onBeforeUnmount` (§5)                        |
| `index.html`                                 | inline pre-paint script, `theme-color`                                                    |
| components using `text-white` (6 files)      | → `text-on-accent`                                                                        |
| `android/app/src/main/res/drawable-night-*`  | dark splash (if approved)                                                                 |
| `AGENTS.md`                                  | §4 tree, §7.1 key exception, §8.8 menu, new §8.20 Weergave, §9 dark tokens (Dutch)        |

## 5. Design points for the user

1. **Palette**: Casita dark as above, Lijsten's light untouched. Accent `#F0804A` in dark (brighter than light's `#E66D35`, as in HA).
2. **Text on the accent in dark is dark** (`#1B1815`), as in HA; the token `white` becomes `on-accent`.
3. **Light contrast**: today's light theme misses AA on muted text (3.0), accent text (2.8), white on accent buttons (3.2), placeholders (2.3). Recommendation: keep light unchanged in this PR (the user's approved look) and file a follow-up issue with a minimal fix proposal.
4. **Per-device key without userId**: `lijstjes:theme` (the login screen and first paint come before a user). Second documented exception in §7.1.
5. **Drawer**: `Weergave` eyebrow + segmented `Licht | Donker | Systeem` between `+ Nieuw lijstje` and `Account`.
6. **Dark native splash** following the device setting: recommended (cheap: same PNGs, dark background).

## 6. Acceptance (the issue's Done-when)

- [ ] a dark token set in `tokens.css` (every colour token has a dark value; contrast WCAG AA for text and controls)
- [ ] a Weergave setting in the menu drawer: Licht / Donker / Systeem (default Systeem, follows `prefers-color-scheme` live), remembered per device
- [ ] no flash of the wrong theme on load (set before first paint); Android status/navigation bar and splash follow sensibly; `theme-color` meta updates
- [ ] all screens checked in dark: overview, list, tasks day view, dialogs, sync pill, login
- [ ] specs (data/ARIA attributes), AGENTS.md updated (Dutch)
- [ ] 360 and 1280 screenshots light and dark on the `pr-assets` branch; phone-reachable preview (private artifact with in-page mock); the look goes to the user for approval
- [ ] PR into development
