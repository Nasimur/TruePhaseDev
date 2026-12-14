import type { PeriodRecord } from "../../models/types";
import type { PredictionResult } from "../predictions/predictNextPeriod";
import { dateKey } from "./dateUtils";

type DayKind = "period" | "estimated" | "log" | "plain";

export type YearMonthSummary = {
  month: Date;
  label: string;
  /** Leading blanks, then one entry per day of the month. */
  cells: ({
    key: string;
    kind: DayKind;
    today: boolean;
    future: boolean;
  } | null)[];
  periodDays: number;
  logDays: number;
  estimatedDays: number;
};

const monthName = new Intl.DateTimeFormat("en-US", {
  month: "long",
  timeZone: "UTC",
});

/** Summarises each month of `year` for the 12-month view. Pure, so it can be tested directly. */
export function summariseYear(
  year: number,
  periods: readonly PeriodRecord[],
  loggedDates: ReadonlySet<string>,
  prediction: PredictionResult | null,
  today: string,
): YearMonthSummary[] {
  const estimate =
    prediction?.kind === "estimate" ? prediction.uncertainty : null;
  return Array.from({ length: 12 }, (_, index) => {
    const month = new Date(Date.UTC(year, index, 1));
    const daysInMonth = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
    const cells: YearMonthSummary["cells"] = Array.from(
      { length: month.getUTCDay() },
      () => null,
    );
    let periodDays = 0;
    let logDays = 0;
    let estimatedDays = 0;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = dateKey(new Date(Date.UTC(year, index, day)));
      const recorded = periods.some(
        (record) => record.startDate <= key && key <= (record.endDate ?? today),
      );
      const estimated =
        !recorded &&
        estimate !== null &&
        key >= estimate.earliestStartDate &&
        key <= estimate.latestStartDate;
      const logged = loggedDates.has(key);
      if (recorded) periodDays += 1;
      if (estimated) estimatedDays += 1;
      if (logged) logDays += 1;
      cells.push({
        key,
        kind: recorded
          ? "period"
          : estimated
            ? "estimated"
            : logged
              ? "log"
              : "plain",
        today: key === today,
        future: key > today,
      });
    }
    return {
      month,
      label: monthName.format(month),
      cells,
      periodDays,
      logDays,
      estimatedDays,
    };
  });
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function YearView({
  year,
  periods,
  loggedDates,
  prediction,
  today,
  onOpenMonth,
}: {
  year: number;
  periods: readonly PeriodRecord[];
  loggedDates: ReadonlySet<string>;
  prediction: PredictionResult | null;
  today: string;
  onOpenMonth: (month: Date) => void;
}) {
  const months = summariseYear(year, periods, loggedDates, prediction, today);
  return (
    <div className="year-grid" aria-label={`${year} at a glance`} role="list">
      {months.map((summary) => {
        const details = [
          plural(summary.periodDays, "period day"),
          plural(summary.logDays, "daily log"),
          summary.estimatedDays > 0 ? "includes the estimated next period" : "",
        ]
          .filter(Boolean)
          .join(", ");
        const isCurrent =
          today.slice(0, 7) === dateKey(summary.month).slice(0, 7);
        return (
          <div role="listitem" key={summary.label}>
            <button
              type="button"
              className={`year-month${isCurrent ? " current" : ""}`}
              aria-label={`${summary.label} ${year}: ${details}. Open month.`}
              onClick={() => onOpenMonth(summary.month)}
            >
              <span className="year-month-name">
                {summary.label.slice(0, 3)}
              </span>
              <span className="year-month-days" aria-hidden="true">
                {summary.cells.map((cell, index) =>
                  cell ? (
                    <i
                      key={cell.key}
                      className={`year-day ${cell.kind}${cell.today ? " today" : ""}${cell.future ? " future" : ""}`}
                    />
                  ) : (
                    <i key={`blank-${index}`} className="year-day blank" />
                  ),
                )}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
