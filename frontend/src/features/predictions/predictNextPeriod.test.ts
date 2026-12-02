import { describe, expect, it } from "vitest";

import type { PeriodRecord } from "../../models/types";
import { predictNextPeriod } from "./predictNextPeriod";

const record = (
  id: string,
  startDate: string,
  endDate: string | null,
): PeriodRecord => ({ id, startDate, endDate });

describe("predictNextPeriod", () => {
  it("matches the short-history Marcus-algo-2 reference case", () => {
    const result = predictNextPeriod(
      [
        record("a1", "2026-08-03", "2026-08-07"),
        record("b2", "2026-08-31", "2026-09-04"),
        record("c3", "2026-09-29", "2026-10-03"),
        record("d4", "2026-10-27", null),
      ],
      "2026-11-10",
    );

    expect(result).toMatchObject({
      kind: "estimate",
      nextStartDate: "2026-11-24",
      cycleLengthDays: 28,
      uncertainty: {
        earliestStartDate: "2026-11-21",
        latestStartDate: "2026-11-27",
      },
      cyclesUsed: 3,
      overdue: false,
      confidence: { score: 0.775, level: "high" },
    });
  });

  it("matches the reference case with an excluded 94-day gap", () => {
    const result = predictNextPeriod(
      [
        record("s1", "2026-03-02", "2026-03-06"),
        record("s2", "2026-03-31", "2026-04-04"),
        record("s3", "2026-04-27", "2026-05-02"),
        record("s4", "2026-05-27", "2026-05-31"),
        record("s5", "2026-08-29", "2026-09-02"),
        record("s6", "2026-09-27", "2026-10-01"),
        record("s7", "2026-10-25", "2026-10-30"),
        record("s8", "2026-11-23", null),
      ],
      "2026-12-02",
    );

    expect(result).toMatchObject({
      kind: "estimate",
      nextStartDate: "2026-12-22",
      cycleLengthDays: 29,
      uncertainty: {
        earliestStartDate: "2026-12-20",
        latestStartDate: "2026-12-24",
        basis: expect.stringContaining("1 unusual gap(s) left out"),
      },
      cyclesUsed: 6,
      confidence: { score: 0.823, level: "high" },
    });
  });

  it.each([
    [[], "too-few-cycles"],
    [[record("only", "2026-11-01", null)], "ongoing-only"],
    [
      [
        record("a", "2026-10-01", "2026-10-05"),
        record("b", "2026-10-04", null),
      ],
      "inconsistent-records",
    ],
  ] as const)(
    "returns an insufficient state for limited or invalid history",
    (history, reason) => {
      expect(predictNextPeriod(history, "2026-12-02")).toMatchObject({
        kind: "insufficient-data",
        reason,
      });
    },
  );

  it("is order independent and reports an overdue estimate", () => {
    const history = [
      record("third", "2026-03-01", "2026-03-05"),
      record("first", "2026-01-01", "2026-01-05"),
      record("fourth", "2026-04-01", "2026-04-05"),
      record("second", "2026-01-31", "2026-02-04"),
    ];
    expect(predictNextPeriod(history, "2026-06-01")).toMatchObject({
      kind: "estimate",
      overdue: true,
    });
  });
});
