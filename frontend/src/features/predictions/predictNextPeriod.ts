import type { PeriodRecord } from "../../models/types";
import { isRealDate } from "../periods/dateUtils";

const MIN_CYCLE_DAYS = 15;
const MAX_CYCLE_DAYS = 90;
const MIN_CYCLES = 2;
const RECENT_CYCLES = 6;
const MIN_CALIBRATION_ROWS = 30;
// Missed logs: a gap of about 2x or 3x the usual cycle, in an otherwise steady
// history, is treated as periods that were never logged and is left out.
const MISSED_LOG_MIN_OTHER_CYCLES = 3;
const MISSED_LOG_MAX_SPREAD_DAYS = 4;
const MISSED_LOG_TOLERANCE_DAYS = 3;
// Personal ranges: when cycles vary a lot, the window is at least
// PERSONAL_RANGE_FACTOR x the person's own spread.
const LONG_WINDOW_CYCLES = 12;
const VARIABLE_SPREAD_DAYS = 4;
const PERSONAL_RANGE_FACTOR = 1.2;

type ConfidenceLevel = "low" | "medium" | "high";

export type PredictionResult =
  | {
      kind: "estimate";
      nextStartDate: string;
      cycleLengthDays: number;
      uncertainty: {
        earliestStartDate: string;
        latestStartDate: string;
        basis: string;
      };
      cyclesUsed: number;
      overdue: boolean;
      confidence: {
        score: number;
        level: ConfidenceLevel;
        basis: string;
      };
    }
  | {
      kind: "insufficient-data";
      reason: "too-few-cycles" | "ongoing-only" | "inconsistent-records";
      cyclesNeeded?: number;
    };

type Calibration = {
  rows: number;
  halfWidthDays: number;
  confidence: number;
};

// Aggregate parameters from the trained reference model on Marcus-algo-2.
// They contain no individual health records and keep inference fully on-device.
const MODEL = {
  intercept: 4.2705788929912964,
  weights: {
    secondLastCycle: 0.04753562920750776,
    thirdLastCycle: 0.0482757080944379,
    recentMean: 0.7117826876363559,
    recentSpread: 0.011194638299584371,
    lastPeriodLength: 0.24398344146176554,
  },
  imputeLastPeriodLength: 5.175257731958763,
  calibration: {
    "*|*": { rows: 1358, halfWidthDays: 3, confidence: 0.71 },
    "1-2|*": { rows: 135, halfWidthDays: 3, confidence: 0.708 },
    "1-2|high": { rows: 18, halfWidthDays: 6, confidence: 0.65 },
    "1-2|low": { rows: 82, halfWidthDays: 3, confidence: 0.714 },
    "1-2|medium": { rows: 35, halfWidthDays: 3, confidence: 0.703 },
    "3-5|*": { rows: 362, halfWidthDays: 3, confidence: 0.679 },
    "3-5|high": { rows: 39, halfWidthDays: 5, confidence: 0.39 },
    "3-5|low": { rows: 198, halfWidthDays: 3, confidence: 0.775 },
    "3-5|medium": { rows: 125, halfWidthDays: 4, confidence: 0.614 },
    "6+|*": { rows: 861, halfWidthDays: 3, confidence: 0.722 },
    "6+|high": { rows: 96, halfWidthDays: 5, confidence: 0.429 },
    "6+|low": { rows: 462, halfWidthDays: 2, confidence: 0.823 },
    "6+|medium": { rows: 303, halfWidthDays: 4, confidence: 0.659 },
  } satisfies Record<string, Calibration>,
} as const;

function parseDate(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

function daysBetween(start: string, end: string): number {
  return Math.round(
    (parseDate(end).getTime() - parseDate(start).getTime()) / 86_400_000,
  );
}

export function addCalendarDays(key: string, days: number): string {
  const date = parseDate(key);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function sampleSpread(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(
    values.reduce((total, value) => total + (value - average) ** 2, 0) /
      (values.length - 1),
  );
}

function historyBand(cycles: number): string {
  return cycles <= 2 ? "1-2" : cycles <= 5 ? "3-5" : "6+";
}

function spreadBand(spread: number): string {
  return spread <= 2 ? "low" : spread <= 4 ? "medium" : "high";
}

/** True when `gap` is about 2 or 3 usual cycles, so 1-2 periods were probably not logged. */
function looksLikeMissedLog(gap: number, others: readonly number[]): boolean {
  if (others.length < MISSED_LOG_MIN_OTHER_CYCLES) return false;
  const usual = median(others);
  const spread = sampleSpread(others);
  const multiple = Math.round(gap / usual);
  return (
    spread <= MISSED_LOG_MAX_SPREAD_DAYS &&
    multiple >= 2 &&
    Math.abs(gap - multiple * usual) <=
      MISSED_LOG_TOLERANCE_DAYS + multiple * spread
  );
}

function confidenceLevel(score: number): ConfidenceLevel {
  return score >= 0.75 ? "high" : score >= 0.55 ? "medium" : "low";
}

function validHistory(history: readonly PeriodRecord[]): boolean {
  if (
    history.some(
      (period) =>
        typeof period.id !== "string" ||
        !period.id.trim() ||
        typeof period.startDate !== "string" ||
        !isRealDate(period.startDate) ||
        (period.endDate !== null &&
          (typeof period.endDate !== "string" ||
            !isRealDate(period.endDate) ||
            period.endDate < period.startDate)),
    )
  ) {
    return false;
  }

  return history.slice(0, -1).every((period, index) => {
    const next = history[index + 1]!;
    return period.endDate !== null && next.startDate > period.endDate;
  });
}

export function predictNextPeriod(
  records: readonly PeriodRecord[],
  today: string,
): PredictionResult {
  if (!isRealDate(today)) {
    return { kind: "insufficient-data", reason: "inconsistent-records" };
  }

  const history = [...records].sort((left, right) =>
    left.startDate.localeCompare(right.startDate),
  );
  if (!validHistory(history)) {
    return { kind: "insufficient-data", reason: "inconsistent-records" };
  }
  if (!history.length) {
    return {
      kind: "insufficient-data",
      reason: "too-few-cycles",
      cyclesNeeded: MIN_CYCLES,
    };
  }
  if (history.length === 1 && history[0]!.endDate === null) {
    return { kind: "insufficient-data", reason: "ongoing-only" };
  }

  const allCycles = history
    .slice(1)
    .map((period, index) =>
      daysBetween(history[index]!.startDate, period.startDate),
    );
  const plausibleCycles = allCycles.filter(
    (length) => length >= MIN_CYCLE_DAYS && length <= MAX_CYCLE_DAYS,
  );
  const validCycles = plausibleCycles.filter(
    (length, index) =>
      !looksLikeMissedLog(length, [
        ...plausibleCycles.slice(0, index),
        ...plausibleCycles.slice(index + 1),
      ]),
  );
  if (validCycles.length < MIN_CYCLES) {
    return {
      kind: "insufficient-data",
      reason: "too-few-cycles",
      cyclesNeeded: MIN_CYCLES - validCycles.length,
    };
  }

  const recent = validCycles.slice(-RECENT_CYCLES);
  const spread = sampleSpread(recent);
  const personalSpread = Math.max(
    spread,
    sampleSpread(validCycles.slice(-LONG_WINDOW_CYCLES)),
  );
  // A variable history (recently or over the last 12 cycles) uses the variable
  // calibration group and a window that covers the person's own spread.
  const variable = personalSpread > VARIABLE_SPREAD_DAYS;
  const fallback = median(recent);
  const nthLast = (position: number) =>
    validCycles.length >= position
      ? validCycles[validCycles.length - position]!
      : fallback;
  const completedLengths = history
    .filter(
      (period): period is PeriodRecord & { endDate: string } =>
        period.endDate !== null,
    )
    .map((period) => daysBetween(period.startDate, period.endDate) + 1);
  const lastPeriodLength =
    completedLengths.at(-1) ?? MODEL.imputeLastPeriodLength;

  const rawLength =
    MODEL.intercept +
    MODEL.weights.secondLastCycle * nthLast(2) +
    MODEL.weights.thirdLastCycle * nthLast(3) +
    MODEL.weights.recentMean * mean(recent) +
    MODEL.weights.recentSpread * spread +
    MODEL.weights.lastPeriodLength * lastPeriodLength;
  const cycleLengthDays = Math.min(
    MAX_CYCLE_DAYS,
    Math.max(MIN_CYCLE_DAYS, Math.round(rawLength)),
  );
  const nextStartDate = addCalendarDays(
    history.at(-1)!.startDate,
    cycleLengthDays,
  );

  const broadBand = historyBand(validCycles.length);
  const specificKey = `${broadBand}|${spreadBand(variable ? personalSpread : spread)}`;
  const candidates = [specificKey, `${broadBand}|*`, "*|*"];
  const group = candidates.find((key) => {
    const row = MODEL.calibration[key as keyof typeof MODEL.calibration];
    return row && (row.rows >= MIN_CALIBRATION_ROWS || key === "*|*");
  })!;
  const calibration =
    MODEL.calibration[group as keyof typeof MODEL.calibration];
  const halfWidthDays = variable
    ? Math.max(
        calibration.halfWidthDays,
        Math.round(PERSONAL_RANGE_FACTOR * personalSpread),
      )
    : calibration.halfWidthDays;
  const excludedCycles = allCycles.length - plausibleCycles.length;
  const missedLogs = plausibleCycles.length - validCycles.length;
  const excludedText =
    (excludedCycles ? `; ${excludedCycles} unusual gap(s) left out` : "") +
    (missedLogs ? `; ${missedLogs} likely missed log(s) left out` : "") +
    (variable ? "; widened for variable cycles" : "");

  return {
    kind: "estimate",
    nextStartDate,
    cycleLengthDays,
    uncertainty: {
      earliestStartDate: addCalendarDays(nextStartDate, -halfWidthDays),
      latestStartDate: addCalendarDays(nextStartDate, halfWidthDays),
      basis: `${recent.length} recent cycles, +/-${halfWidthDays} days${excludedText}`,
    },
    cyclesUsed: recent.length,
    overdue: nextStartDate < today,
    confidence: {
      score: calibration.confidence,
      level: confidenceLevel(calibration.confidence),
      basis: `In similar histories (${group}), ${Math.round(calibration.confidence * 100)}% of periods started within 2 days of the estimate`,
    },
  };
}
