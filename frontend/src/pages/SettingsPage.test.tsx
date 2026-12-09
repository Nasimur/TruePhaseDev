// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DailyLog, PeriodRecord } from "../models/types";
import type { DailyLogRepository } from "../features/periods/dailyLogRepository";
import type { PeriodRepository } from "../features/periods/periodRepository";
import { SettingsPage } from "./SettingsPage";

const periods: PeriodRecord[] = [
  { id: "p1", startDate: "2026-11-01", endDate: "2026-11-05" },
];
const logs: DailyLog[] = [
  {
    date: "2026-11-02",
    painLevel: 3,
    moods: ["calm"],
    energy: "medium",
    flow: "medium",
    notes: "",
  },
];

function repositories(fail = false) {
  const periodRepository = {
    list: async () => {
      if (fail) throw new Error("blocked");
      return periods;
    },
  } as unknown as PeriodRepository;
  const dailyLogRepository = {
    list: async () => logs,
  } as unknown as DailyLogRepository;
  return { periodRepository, dailyLogRepository };
}

let blobs: Blob[];
let click: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  blobs = [];
  URL.createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob);
    return "blob:test";
  });
  URL.revokeObjectURL = vi.fn();
  click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SettingsPage export", () => {
  it("downloads every period and daily log as JSON", async () => {
    render(<SettingsPage {...repositories()} />);
    fireEvent.click(screen.getByRole("button", { name: /Export my data/ }));

    expect(
      (await screen.findByText(/Downloaded 1 periods and 1 daily logs/))
        .textContent,
    ).toBeTruthy();
    expect(click).toHaveBeenCalledTimes(1);
    const link = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(link.download).toMatch(/^truephase-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect(link.isConnected).toBe(false);

    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blobs[0]!);
    });
    const file = JSON.parse(text);
    expect(file).toMatchObject({
      app: "TruePhase",
      version: 1,
      periods,
      dailyLogs: logs,
    });

    // The URL is revoked later, not in the same task as the click.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
  });

  it("shows an error and downloads nothing when records can't be read", async () => {
    render(<SettingsPage {...repositories(true)} />);
    fireEvent.click(screen.getByRole("button", { name: /Export my data/ }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /couldn't be exported/,
    );
    expect(click).not.toHaveBeenCalled();
    expect(
      (
        screen.getByRole("button", {
          name: /Export my data/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
});
