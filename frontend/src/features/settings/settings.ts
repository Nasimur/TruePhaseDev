export type ThemePreference = "light" | "dark";

export const SETTINGS_CHANGED_EVENT = "truephase-settings-changed";

const THEME_KEY = "truephase-theme";
const THEME_COLORS: Record<ThemePreference, string> = {
  light: "#fbf8f5",
  dark: "#211d21",
};

// Preferences live in localStorage, which can be missing or throw (storage
// blocked, some private modes). Fall back to memory so the app never crashes
// over a display preference; the choice then lasts only for this tab.
const memory = new Map<string, string>();

function getItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function setItem(key: string, value: string) {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Kept in memory only.
  }
}

export function readSetting(key: string, fallback: boolean): boolean {
  const stored = getItem(key);
  return stored === null ? fallback : stored === "true";
}

export function writeSetting(key: string, value: boolean) {
  setItem(key, String(value));
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
}

export function readTheme(): ThemePreference {
  return getItem(THEME_KEY) === "dark" ? "dark" : "light";
}

export function writeTheme(theme: ThemePreference) {
  setItem(THEME_KEY, theme);
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
}

/** Applies a theme to the document, including the browser/PWA title bar colour. */
export function applyTheme(theme: ThemePreference) {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLORS[theme]);
}

export const SHOW_CALENDAR_PREDICTION = "truephase-show-calendar-prediction";
export const SHOW_INSIGHTS_PREDICTION = "truephase-show-insights-prediction";
