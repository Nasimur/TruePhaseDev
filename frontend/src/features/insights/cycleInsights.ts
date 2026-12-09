import type { DailyLog, Mood, PeriodRecord } from "../../models/types";
import {
  addCalendarDays,
  type PredictionResult,
} from "../predictions/predictNextPeriod";

/**
 * Calendar-based insights derived from the next-period estimate and the
 * user's own logs. Pure functions: no React, no IndexedDB, no network.
 *
 * These are population approximations, not measurements:
 * - Ovulation is placed LUTEAL_PHASE_DAYS before the next period start.
 * - The fertile window is the six days ending on ovulation day.
 * - The PMS window is the PMS_DAYS days before the next period start.
 */
export const LUTEAL_PHASE_DAYS = 14;
export const FERTILE_DAYS_BEFORE_OVULATION = 5;
export const PMS_DAYS = 5;
export const SHORT_CYCLE_DAYS = 21;
export const MIN_PMS_LOGS = 3;
export const MIN_PMS_CYCLES = 2;
export const MIN_OTHER_LOGS = 3;

const LOW_MOODS: readonly Mood[] = ["sad", "anxious", "irritable"];

export type DateRange = { start: string; end: string };
export type WindowStatus = "upcoming" | "current" | "passed";

export type WindowEstimate = {
  kind: "estimate";
  /** Based on the most likely next start date. */
  likely: DateRange;
  /** Widened by the next-period uncertainty range. */
  possible: DateRange;
  status: WindowStatus;
};

export type Unavailable = {
  kind: "unavailable";
  reason: "no-estimate" | "overdue";
};

export type FertileWindowInsight =
  | (WindowEstimate & {
      ovulationDate: string;
      cautions: Array<"short-cycle" | "low-confidence">;
    })
  | Unavailable;

export type PmsWindowInsight = WindowEstimate | Unavailable;

type Comparison = { premenstrual: number | null; other: number | null };

export type PmsPattern =
  | {
      kind: "pattern";
      premenstrualLogs: number;
      otherLogs: number;
      cycles: number;
      averagePain: Comparison;
      /** Share (0–1) of logs with any mood that include sad, anxious or irritable. */
      lowMoodShare: Comparison;
      /** Share (0–1) of logs with energy recorded that say "low". */
      lowEnergyShare: Comparison;
      /** Moods logged most often in premenstrual days, most frequent first. */
      commonMoods: Mood[];
    }
  | {
      kind: "not-enough-logs";
      premenstrualLogs: number;
      cycles: number;
      otherLogs: number;
    };

export type PmsComparisonBars = {
  moods: Array<{ label: string; premenstrual: number; other: number }>;
  energy: Array<{ label: string; premenstrual: number; other: number }>;
  elevatedPain: Comparison;
};

/** Paired symptom shares for the same PMS/rest-of-cycle cohorts as the pattern threshold. */
export function buildPmsComparisonBars(
  periods: readonly PeriodRecord[], logs: readonly DailyLog[], today: string,
): PmsComparisonBars | null {
  const preDates = new Set<string>();
  for (const period of periods) for (let offset = 1; offset <= PMS_DAYS; offset += 1) {
    const date = addCalendarDays(period.startDate, -offset);
    if (!inAnyPeriod(date, periods, today)) preDates.add(date);
  }
  const pre: DailyLog[] = [], other: DailyLog[] = [];
  const cycles = new Set<string>();
  const byPreDate = new Map<string, string>();
  for (const period of periods) for (let offset = 1; offset <= PMS_DAYS; offset += 1) {
    const date = addCalendarDays(period.startDate, -offset);
    if (!inAnyPeriod(date, periods, today)) byPreDate.set(date, period.startDate);
  }
  for (const log of logs) {
    if (log.date > today || inAnyPeriod(log.date, periods, today)) continue;
    if (preDates.has(log.date)) { pre.push(log); const cycle = byPreDate.get(log.date); if (cycle) cycles.add(cycle); }
    else other.push(log);
  }
  if (pre.length < MIN_PMS_LOGS || cycles.size < MIN_PMS_CYCLES || other.length < MIN_OTHER_LOGS) return null;
  const shareOf = (group: DailyLog[], predicate: (log: DailyLog) => boolean, eligible: (item: DailyLog) => boolean = () => true) => {
    const entries = group.filter(eligible);
    return entries.length ? entries.filter(predicate).length / entries.length : 0;
  };
  const moodCounts = new Map<Mood, number>();
  for (const log of [...pre, ...other]) for (const mood of log.moods) moodCounts.set(mood, (moodCounts.get(mood) ?? 0) + 1);
  const moods = [...moodCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([mood]) => ({
    label: mood,
    premenstrual: shareOf(pre, (log) => log.moods.includes(mood), (log) => log.moods.length > 0),
    other: shareOf(other, (log) => log.moods.includes(mood), (log) => log.moods.length > 0),
  }));
  const energies = (["low", "medium", "high"] as const).map((energy) => ({
    label: `${energy} energy`,
    premenstrual: shareOf(pre, (log) => log.energy === energy, (log) => log.energy !== null),
    other: shareOf(other, (log) => log.energy === energy, (log) => log.energy !== null),
  }));
  return {
    moods,
    energy: energies,
    elevatedPain: {
      premenstrual: shareOf(pre, (log) => (log.painLevel ?? 0) >= 5, (log) => log.painLevel !== null),
      other: shareOf(other, (log) => (log.painLevel ?? 0) >= 5, (log) => log.painLevel !== null),
    },
  };
}

export type TimelineSegment = {
  kind: "period" | "fertile" | "ovulation" | "pms" | "next-period";
} & DateRange;

export type CycleTimeline = {
  start: string;
  end: string;
  days: number;
  today: string | null;
  segments: TimelineSegment[];
};

function daysBetween(start: string, end: string): number {
  return Math.round(
    (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
      86_400_000,
  );
}

function statusFor(range: DateRange, today: string): WindowStatus {
  if (today < range.start) return "upcoming";
  if (today > range.end) return "passed";
  return "current";
}

export function estimateFertileWindow(
  prediction: PredictionResult,
  today: string,
): FertileWindowInsight {
  if (prediction.kind !== "estimate") {
    return { kind: "unavailable", reason: "no-estimate" };
  }
  if (prediction.overdue) return { kind: "unavailable", reason: "overdue" };

  const ovulationDate = addCalendarDays(
    prediction.nextStartDate,
    -LUTEAL_PHASE_DAYS,
  );
  const likely = {
    start: addCalendarDays(ovulationDate, -FERTILE_DAYS_BEFORE_OVULATION),
    end: ovulationDate,
  };
  const possible = {
    start: addCalendarDays(
      prediction.uncertainty.earliestStartDate,
      -LUTEAL_PHASE_DAYS - FERTILE_DAYS_BEFORE_OVULATION,
    ),
    end: addCalendarDays(
      prediction.uncertainty.latestStartDate,
      -LUTEAL_PHASE_DAYS,
    ),
  };
  const cautions: Array<"short-cycle" | "low-confidence"> = [];
  if (prediction.cycleLengthDays < SHORT_CYCLE_DAYS)
    cautions.push("short-cycle");
  if (prediction.confidence.level === "low") cautions.push("low-confidence");

  return {
    kind: "estimate",
    ovulationDate,
    likely,
    possible,
    status: statusFor(likely, today),
    cautions,
  };
}

export function estimatePmsWindow(
  prediction: PredictionResult,
  today: string,
): PmsWindowInsight {
  if (prediction.kind !== "estimate") {
    return { kind: "unavailable", reason: "no-estimate" };
  }
  if (prediction.overdue) return { kind: "unavailable", reason: "overdue" };

  const likely = {
    start: addCalendarDays(prediction.nextStartDate, -PMS_DAYS),
    end: addCalendarDays(prediction.nextStartDate, -1),
  };
  return {
    kind: "estimate",
    likely,
    possible: {
      start: addCalendarDays(
        prediction.uncertainty.earliestStartDate,
        -PMS_DAYS,
      ),
      end: addCalendarDays(prediction.uncertainty.latestStartDate, -1),
    },
    status: statusFor(likely, today),
  };
}

function inAnyPeriod(
  date: string,
  periods: readonly PeriodRecord[],
  today: string,
) {
  return periods.some(
    (period) => date >= period.startDate && date <= (period.endDate ?? today),
  );
}

function average(values: number[]): number | null {
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : null;
}

function share<T>(items: T[], matches: (item: T) => boolean): number | null {
  return items.length ? items.filter(matches).length / items.length : null;
}

/**
 * Compares logs from the PMS_DAYS days before each recorded period start
 * with logs from other days outside a period. Period days are excluded from
 * both groups so period symptoms don't skew the comparison.
 */
export function findPmsPattern(
  periods: readonly PeriodRecord[],
  logs: readonly DailyLog[],
  today: string,
): PmsPattern {
  const premenstrualDates = new Map<string, string>(); // date -> period start
  for (const period of periods) {
    for (let offset = 1; offset <= PMS_DAYS; offset += 1) {
      const date = addCalendarDays(period.startDate, -offset);
      if (!inAnyPeriod(date, periods, today)) {
        premenstrualDates.set(date, period.startDate);
      }
    }
  }

  const premenstrual: DailyLog[] = [];
  const other: DailyLog[] = [];
  const cycles = new Set<string>();
  for (const log of logs) {
    if (log.date > today || inAnyPeriod(log.date, periods, today)) continue;
    const cycle = premenstrualDates.get(log.date);
    if (cycle) {
      premenstrual.push(log);
      cycles.add(cycle);
    } else {
      other.push(log);
    }
  }

  if (
    premenstrual.length < MIN_PMS_LOGS ||
    cycles.size < MIN_PMS_CYCLES ||
    other.length < MIN_OTHER_LOGS
  ) {
    return {
      kind: "not-enough-logs",
      premenstrualLogs: premenstrual.length,
      cycles: cycles.size,
      otherLogs: other.length,
    };
  }

  const pain = (group: DailyLog[]) =>
    average(
      group.flatMap((log) => (log.painLevel === null ? [] : [log.painLevel])),
    );
  const lowMood = (group: DailyLog[]) =>
    share(
      group.filter((log) => log.moods.length > 0),
      (log) => log.moods.some((mood) => LOW_MOODS.includes(mood)),
    );
  const lowEnergy = (group: DailyLog[]) =>
    share(
      group.filter((log) => log.energy !== null),
      (log) => log.energy === "low",
    );

  const moodCounts = new Map<Mood, number>();
  for (const log of premenstrual) {
    for (const mood of log.moods) {
      moodCounts.set(mood, (moodCounts.get(mood) ?? 0) + 1);
    }
  }
  const commonMoods = [...moodCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([mood]) => mood);

  return {
    kind: "pattern",
    premenstrualLogs: premenstrual.length,
    otherLogs: other.length,
    cycles: cycles.size,
    averagePain: { premenstrual: pain(premenstrual), other: pain(other) },
    lowMoodShare: {
      premenstrual: lowMood(premenstrual),
      other: lowMood(other),
    },
    lowEnergyShare: {
      premenstrual: lowEnergy(premenstrual),
      other: lowEnergy(other),
    },
    commonMoods,
  };
}

/**
 * One cycle from the latest recorded period start to the end of the next
 * period's possible start range, with the windows above placed on it.
 */
export function buildCycleTimeline(
  periods: readonly PeriodRecord[],
  prediction: PredictionResult,
  today: string,
): CycleTimeline | null {
  if (prediction.kind !== "estimate" || prediction.overdue) return null;
  const latest = [...periods]
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .at(-1);
  if (!latest) return null;

  const start = latest.startDate;
  const end = prediction.uncertainty.latestStartDate;
  const fertile = estimateFertileWindow(prediction, today);
  const pms = estimatePmsWindow(prediction, today);
  const segments: TimelineSegment[] = [
    {
      kind: "period",
      start,
      end: latest.endDate ?? (today < end ? today : end),
    },
  ];
  if (fertile.kind === "estimate") {
    segments.push({ kind: "fertile", ...fertile.likely });
    segments.push({
      kind: "ovulation",
      start: fertile.ovulationDate,
      end: fertile.ovulationDate,
    });
  }
  if (pms.kind === "estimate") segments.push({ kind: "pms", ...pms.likely });
  segments.push({
    kind: "next-period",
    start: prediction.uncertainty.earliestStartDate,
    end,
  });

  return {
    start,
    end,
    days: daysBetween(start, end) + 1,
    today: today >= start && today <= end ? today : null,
    segments,
  };
}

/** Position of a date on the timeline as a percentage from the left. */
export function timelineOffset(timeline: CycleTimeline, date: string): number {
  return (daysBetween(timeline.start, date) / timeline.days) * 100;
}
