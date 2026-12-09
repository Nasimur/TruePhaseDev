// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyTheme,
  readSetting,
  readTheme,
  SETTINGS_CHANGED_EVENT,
  writeSetting,
  writeTheme,
} from "./settings";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  document.head.innerHTML = "";
});

describe("settings", () => {
  it("stores preferences and announces the change", () => {
    const listener = vi.fn();
    window.addEventListener(SETTINGS_CHANGED_EVENT, listener);
    writeTheme("dark");
    writeSetting("example", false);
    window.removeEventListener(SETTINGS_CHANGED_EVENT, listener);

    expect(readTheme()).toBe("dark");
    expect(readSetting("example", true)).toBe(false);
    expect(readSetting("missing", true)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("keeps working in memory when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(() => readTheme()).not.toThrow();
    expect(() => writeTheme("light")).not.toThrow();
    expect(readTheme()).toBe("light");
    expect(() => writeTheme("dark")).not.toThrow();
    expect(readTheme()).toBe("dark");
    expect(() => writeSetting("blocked-example", false)).not.toThrow();
    expect(readSetting("blocked-example", true)).toBe(false);
  });

  it("applies the theme to the page and the browser title bar", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#fbf8f5">';
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content"),
    ).toBe("#211d21");
    applyTheme("light");
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content"),
    ).toBe("#fbf8f5");
  });
});
