/**
 * Weergave (LST-0053): de voorkeur Licht / Donker / Systeem en het thema dat
 * daaruit volgt. Pure functies; `useTheme` past het toe. Het inline script in
 * `index.html` doet hetzelfde vóór de eerste paint (theme.spec.ts houdt key,
 * media query en kleuren gelijk).
 */

export type ThemePreference = "light" | "dark" | "system";
export type Theme = "light" | "dark";

export const THEME_PREFERENCES: readonly ThemePreference[] = [
  "light",
  "dark",
  "system",
];

/**
 * Per toestel, niet per gebruiker: het inlogscherm en de eerste paint komen
 * vóór een gebruiker bekend is (tweede uitzondering op §7.1).
 */
export const THEME_STORAGE_KEY = "lijstjes:theme";

export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** `theme-color` (adresbalk, PWA): de papierkleur van elk thema. */
export const THEME_COLOR: Record<Theme, string> = {
  light: "#f7f1e8",
  dark: "#1b1815",
};

/** Een opgeslagen waarde als voorkeur; alles wat onbekend is wordt Systeem. */
export function parseThemePreference(raw: unknown): ThemePreference {
  return THEME_PREFERENCES.find((pref) => pref === raw) ?? "system";
}

export function resolveTheme(
  pref: ThemePreference,
  systemDark: boolean,
): Theme {
  if (pref === "system") return systemDark ? "dark" : "light";
  return pref;
}
