export type ThemePreference = "light" | "dark";

export const SETTINGS_CHANGED_EVENT = "truephase-settings-changed";

export function readSetting(key: string, fallback: boolean): boolean {
  return localStorage.getItem(key) === null
    ? fallback
    : localStorage.getItem(key) === "true";
}

export function writeSetting(key: string, value: boolean) {
  localStorage.setItem(key, String(value));
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
}

export function readTheme(): ThemePreference {
  return localStorage.getItem("truephase-theme") === "dark" ? "dark" : "light";
}

export function writeTheme(theme: ThemePreference) {
  localStorage.setItem("truephase-theme", theme);
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT));
}

export const SHOW_CALENDAR_PREDICTION = "truephase-show-calendar-prediction";
export const SHOW_INSIGHTS_PREDICTION = "truephase-show-insights-prediction";
