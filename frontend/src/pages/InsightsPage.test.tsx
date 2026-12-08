// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import fixture from "../demo/demoData.json";
import type { DailyLog, PeriodRecord } from "../models/types";
import type { DailyLogRepository } from "../features/periods/dailyLogRepository";
import type { PeriodRepository } from "../features/periods/periodRepository";
import { InsightsPage } from "./InsightsPage";

afterEach(cleanup);

function repositories(periods: PeriodRecord[], logs: DailyLog[]) {
  const periodRepository: PeriodRepository = {
    list: async () => periods,
    save: async () => {
      throw new Error("read only");
    },
    remove: async () => {
      throw new Error("read only");
    },
  };
  const dailyLogRepository: DailyLogRepository = {
    list: async () => logs,
    getByDate: async () => undefined,
    save: async () => {
      throw new Error("read only");
    },
    remove: async () => {
      throw new Error("read only");
    },
  };
  return { periodRepository, dailyLogRepository };
}

function renderPage(
  periods: PeriodRecord[],
  logs: DailyLog[],
  today = "2026-12-08",
) {
  render(
    <MemoryRouter>
      <InsightsPage {...repositories(periods, logs)} today={today} />
    </MemoryRouter>,
  );
}

describe("InsightsPage with the demo profile", () => {
  const periods = fixture.periods as PeriodRecord[];
  const logs = fixture.dailyLogs as DailyLog[];

  it("shows the fertile window, PMS days and the user's PMS pattern", async () => {
    renderPage(periods, logs);

    const fertile = await screen.findByRole("heading", {
      name: "Dec 10 – Dec 15",
    });
    const fertileCard = fertile.closest("section")!;
    expect(within(fertileCard).getByText("Upcoming")).toBeTruthy();
    expect(fertileCard.textContent).toContain("December 15, 2026");
    expect(fertileCard.textContent).toContain("not birth control");

    const pms = screen.getByRole("heading", { name: "Dec 24 – Dec 28" });
    const pmsCard = pms.closest("section")!;
    const table = within(pmsCard).getByRole("table");
    const painRow = within(table).getByRole("row", { name: /Average pain/ });
    const [before, other] = within(painRow)
      .getAllByRole("cell")
      .map((cell) => Number(cell.textContent));
    expect(before).toBeGreaterThan(other!);
    expect(pmsCard.textContent).toContain("irritable");
    expect(pmsCard.textContent).toContain("not a diagnosis");
  });

  it("draws the cycle timeline with a text legend", async () => {
    renderPage(periods, logs);
    const timeline = await screen.findByRole("region", {
      name: "This cycle at a glance",
    });
    const items = within(timeline)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(items).toEqual([
      "Period: Nov 30 – Dec 4",
      "Fertile window: Dec 10 – Dec 15",
      "Estimated ovulation: December 15, 2026",
      "PMS days: Dec 24 – Dec 28",
      "Next period range: Dec 27 – Dec 31",
      "Today: December 8, 2026",
    ]);
  });

  it("marks the fertile window as happening now on the showcase date", async () => {
    renderPage(periods, logs, "2026-12-14");
    const fertile = await screen.findByRole("heading", {
      name: "Dec 10 – Dec 15",
    });
    expect(
      within(fertile.closest("section")!).getByText("Happening now"),
    ).toBeTruthy();
  });
});

describe("InsightsPage without enough history", () => {
  it("explains what to log instead of guessing", async () => {
    renderPage([], []);
    const headings = await screen.findAllByRole("heading", {
      name: "Not available yet",
    });
    expect(headings).toHaveLength(2);
    expect(
      screen.queryByRole("region", { name: "This cycle at a glance" }),
    ).toBe(null);
    expect(
      screen.getByText(/Log how you feel in the days before/),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBe(null);
  });

  it("shows an error when records can't be loaded", async () => {
    const failing = repositories([], []);
    failing.periodRepository.list = async () => {
      throw new Error("blocked");
    };
    render(
      <MemoryRouter>
        <InsightsPage {...failing} today="2026-12-08" />
      </MemoryRouter>,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Unable to load your records/,
    );
  });
});
