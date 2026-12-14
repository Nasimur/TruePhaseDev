// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PeriodRecord } from "../../models/types";
import type { PredictionResult } from "../predictions/predictNextPeriod";
import { summariseYear, YearView } from "./YearView";

afterEach(cleanup);

const periods: PeriodRecord[] = [
  { id: "a", startDate: "2026-01-30", endDate: "2026-02-02" },
  { id: "b", startDate: "2026-12-12", endDate: null },
];
const prediction = {
  kind: "estimate",
  nextStartDate: "2026-12-15",
  cycleLengthDays: 30,
  uncertainty: {
    earliestStartDate: "2026-12-13",
    latestStartDate: "2026-12-17",
    basis: "",
  },
  cyclesUsed: 2,
  overdue: false,
  confidence: { score: 0.7, level: "medium", basis: "" },
} satisfies PredictionResult;

describe("summariseYear", () => {
  const months = summariseYear(
    2026,
    periods,
    new Set(["2026-02-10", "2026-12-13"]),
    prediction,
    "2026-12-14",
  );

  it("lays out each month with leading blanks for the first weekday", () => {
    expect(months).toHaveLength(12);
    // January 1, 2026 is a Thursday: four blanks, then 31 days.
    expect(months[0]!.cells.slice(0, 4)).toEqual([null, null, null, null]);
    expect(months[0]!.cells.filter(Boolean)).toHaveLength(31);
    expect(months[1]!.cells.filter(Boolean)).toHaveLength(28);
  });

  it("counts periods across a month boundary and logs per month", () => {
    expect(months[0]!.periodDays).toBe(2);
    expect(months[1]!.periodDays).toBe(2);
    expect(months[1]!.logDays).toBe(1);
  });

  it("runs an ongoing period to today and never marks recorded days as estimated", () => {
    const december = months[11]!;
    const kinds = Object.fromEntries(
      december.cells.filter(Boolean).map((cell) => [cell!.key, cell!.kind]),
    );
    expect(kinds["2026-12-12"]).toBe("period");
    expect(kinds["2026-12-13"]).toBe("period"); // logged, but the period wins
    expect(kinds["2026-12-14"]).toBe("period");
    expect(kinds["2026-12-15"]).toBe("estimated");
    expect(kinds["2026-12-18"]).toBe("plain");
    expect(december.periodDays).toBe(3);
    expect(december.estimatedDays).toBe(3);
    expect(december.cells.find((cell) => cell?.today)?.key).toBe("2026-12-14");
  });

  it("shows no estimate when predictions are hidden", () => {
    const hidden = summariseYear(2026, periods, new Set(), null, "2026-12-14");
    expect(hidden[11]!.estimatedDays).toBe(0);
  });
});

describe("YearView", () => {
  it("labels each month for screen readers and opens it on click", () => {
    const onOpenMonth = vi.fn();
    render(
      <YearView
        year={2026}
        periods={periods}
        loggedDates={new Set(["2026-02-10"])}
        prediction={prediction}
        today="2026-12-14"
        onOpenMonth={onOpenMonth}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    const february = screen.getByRole("button", {
      name: "February 2026: 2 period days, 1 daily log. Open month.",
    });
    fireEvent.click(february);
    expect(onOpenMonth).toHaveBeenCalledWith(new Date(Date.UTC(2026, 1, 1)));
    expect(
      screen.getByRole("button", {
        name: /^December 2026: .*includes the estimated next period/,
      }),
    ).toBeTruthy();
  });
});
