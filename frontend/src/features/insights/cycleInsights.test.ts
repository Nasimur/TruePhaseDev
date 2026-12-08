import { describe, expect, it } from "vitest";

import type { DailyLog, PeriodRecord } from "../../models/types";
import {
  predictNextPeriod,
  type PredictionResult,
} from "../predictions/predictNextPeriod";
import {
  buildCycleTimeline,
  estimateFertileWindow,
  estimatePmsWindow,
  findPmsPattern,
} from "./cycleInsights";

function estimate(
  overrides: Partial<Extract<PredictionResult, { kind: "estimate" }>> = {},
): PredictionResult {
  return {
    kind: "estimate",
    nextStartDate: "2026-12-29",
    cycleLengthDays: 29,
    uncertainty: {
      earliestStartDate: "2026-12-27",
      latestStartDate: "2026-12-31",
      basis: "",
    },
    cyclesUsed: 6,
    overdue: false,
    confidence: { score: 0.82, level: "high", basis: "" },
    ...overrides,
  };
}

function log(date: string, patch: Partial<DailyLog> = {}): DailyLog {
  return {
    date,
    painLevel: null,
    moods: [],
    energy: null,
    flow: null,
    notes: null,
    ...patch,
  };
}

const period = (id: string, startDate: string, endDate: string | null) => ({
  id,
  startDate,
  endDate,
});

describe("estimateFertileWindow", () => {
  it("places ovulation 14 days before the next period and a six-day window ending on it", () => {
    const result = estimateFertileWindow(estimate(), "2026-12-08");
    expect(result).toEqual({
      kind: "estimate",
      ovulationDate: "2026-12-15",
      likely: { start: "2026-12-10", end: "2026-12-15" },
      possible: { start: "2026-12-08", end: "2026-12-17" },
      status: "upcoming",
      cautions: [],
    });
  });

  it("reports current and passed status from today's date", () => {
    expect(estimateFertileWindow(estimate(), "2026-12-10")).toMatchObject({
      status: "current",
    });
    expect(estimateFertileWindow(estimate(), "2026-12-15")).toMatchObject({
      status: "current",
    });
    expect(estimateFertileWindow(estimate(), "2026-12-16")).toMatchObject({
      status: "passed",
    });
  });

  it("adds cautions for short cycles and low confidence", () => {
    const result = estimateFertileWindow(
      estimate({
        cycleLengthDays: 19,
        confidence: { score: 0.4, level: "low", basis: "" },
      }),
      "2026-12-08",
    );
    expect(result).toMatchObject({
      cautions: ["short-cycle", "low-confidence"],
    });
  });

  it("is unavailable without an estimate or when the estimate is overdue", () => {
    expect(
      estimateFertileWindow(
        { kind: "insufficient-data", reason: "too-few-cycles" },
        "2026-12-08",
      ),
    ).toEqual({ kind: "unavailable", reason: "no-estimate" });
    expect(
      estimateFertileWindow(estimate({ overdue: true }), "2026-12-08"),
    ).toEqual({ kind: "unavailable", reason: "overdue" });
  });
});

describe("estimatePmsWindow", () => {
  it("covers the five days before the next period", () => {
    expect(estimatePmsWindow(estimate(), "2026-12-25")).toEqual({
      kind: "estimate",
      likely: { start: "2026-12-24", end: "2026-12-28" },
      possible: { start: "2026-12-22", end: "2026-12-30" },
      status: "current",
    });
  });

  it("is unavailable when overdue", () => {
    expect(
      estimatePmsWindow(estimate({ overdue: true }), "2026-12-08"),
    ).toEqual({ kind: "unavailable", reason: "overdue" });
  });
});

describe("findPmsPattern", () => {
  const periods: PeriodRecord[] = [
    period("a", "2026-09-01", "2026-09-05"),
    period("b", "2026-09-29", "2026-10-03"),
    period("c", "2026-10-27", "2026-10-31"),
  ];

  it("compares premenstrual logs with other non-period days", () => {
    const logs = [
      // Premenstrual: before b (Sep 24–28) and before c (Oct 22–26).
      log("2026-09-26", { painLevel: 4, moods: ["irritable"], energy: "low" }),
      log("2026-09-28", {
        painLevel: 5,
        moods: ["anxious", "sad"],
        energy: "low",
      }),
      log("2026-10-24", {
        painLevel: 3,
        moods: ["irritable"],
        energy: "medium",
      }),
      // Other non-period days.
      log("2026-09-12", { painLevel: 1, moods: ["happy"], energy: "high" }),
      log("2026-10-10", { painLevel: 0, moods: ["calm"], energy: "high" }),
      log("2026-10-15", { painLevel: 2, moods: ["irritable"], energy: "low" }),
      // Period days are ignored entirely.
      log("2026-09-30", { painLevel: 9, moods: ["sad"], energy: "low" }),
    ];

    const result = findPmsPattern(periods, logs, "2026-11-10");
    expect(result).toEqual({
      kind: "pattern",
      premenstrualLogs: 3,
      otherLogs: 3,
      cycles: 2,
      averagePain: { premenstrual: 4, other: 1 },
      lowMoodShare: { premenstrual: 1, other: 1 / 3 },
      lowEnergyShare: { premenstrual: 2 / 3, other: 1 / 3 },
      commonMoods: ["irritable", "anxious", "sad"],
    });
  });

  it("asks for more logs until there are enough in at least two cycles", () => {
    const logs = [
      log("2026-09-25", { painLevel: 4 }),
      log("2026-09-26", { painLevel: 4 }),
      log("2026-09-27", { painLevel: 4 }),
      log("2026-09-12"),
      log("2026-10-10"),
      log("2026-10-15"),
    ];
    expect(findPmsPattern(periods, logs, "2026-11-10")).toEqual({
      kind: "not-enough-logs",
      premenstrualLogs: 3,
      cycles: 1,
      otherLogs: 3,
    });
  });

  it("ignores logs dated after today and inside an ongoing period", () => {
    const withOngoing = [...periods, period("d", "2026-11-24", null)];
    const logs = [
      log("2026-11-20", { painLevel: 6 }), // premenstrual for d
      log("2026-11-25", { painLevel: 8 }), // inside ongoing period
      log("2026-12-30", { painLevel: 8 }), // future
    ];
    expect(findPmsPattern(withOngoing, logs, "2026-11-26")).toMatchObject({
      kind: "not-enough-logs",
      premenstrualLogs: 1,
      otherLogs: 0,
    });
  });

  it("returns null comparisons when a group has no values for a measure", () => {
    const logs = [
      log("2026-09-26", { moods: ["irritable"] }),
      log("2026-09-28", { moods: ["sad"] }),
      log("2026-10-24", { moods: ["calm"] }),
      log("2026-09-12"),
      log("2026-10-10"),
      log("2026-10-15"),
    ];
    expect(findPmsPattern(periods, logs, "2026-11-10")).toMatchObject({
      kind: "pattern",
      averagePain: { premenstrual: null, other: null },
      lowMoodShare: { premenstrual: 2 / 3, other: null },
      lowEnergyShare: { premenstrual: null, other: null },
    });
  });
});

describe("buildCycleTimeline", () => {
  it("spans from the latest period start to the latest possible next start", () => {
    const periods = [
      period("a", "2026-10-04", "2026-10-08"),
      period("b", "2026-11-01", "2026-11-05"),
      period("c", "2026-11-30", "2026-12-04"),
    ];
    const timeline = buildCycleTimeline(periods, estimate(), "2026-12-08");
    expect(timeline).toEqual({
      start: "2026-11-30",
      end: "2026-12-31",
      days: 32,
      today: "2026-12-08",
      segments: [
        { kind: "period", start: "2026-11-30", end: "2026-12-04" },
        { kind: "fertile", start: "2026-12-10", end: "2026-12-15" },
        { kind: "ovulation", start: "2026-12-15", end: "2026-12-15" },
        { kind: "pms", start: "2026-12-24", end: "2026-12-28" },
        { kind: "next-period", start: "2026-12-27", end: "2026-12-31" },
      ],
    });
  });

  it("works end to end with the real predictor", () => {
    const periods = [
      period("a", "2026-09-04", "2026-09-07"),
      period("b", "2026-10-04", "2026-10-08"),
      period("c", "2026-11-01", "2026-11-05"),
      period("d", "2026-11-30", "2026-12-04"),
    ];
    const prediction = predictNextPeriod(periods, "2026-12-08");
    const timeline = buildCycleTimeline(periods, prediction, "2026-12-08");
    expect(prediction.kind).toBe("estimate");
    expect(timeline?.segments.map((segment) => segment.kind)).toEqual([
      "period",
      "fertile",
      "ovulation",
      "pms",
      "next-period",
    ]);
  });

  it("is null without a current estimate", () => {
    expect(
      buildCycleTimeline(
        [],
        { kind: "insufficient-data", reason: "too-few-cycles" },
        "2026-12-08",
      ),
    ).toBe(null);
    expect(
      buildCycleTimeline(
        [period("a", "2026-01-01", "2026-01-05")],
        estimate({ overdue: true }),
        "2026-12-08",
      ),
    ).toBe(null);
  });
});
