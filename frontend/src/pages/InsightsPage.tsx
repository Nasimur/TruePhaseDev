import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, CloudRain, Flower2, Info } from "lucide-react";

import type { DailyLog, PeriodRecord } from "../models/types";
import { displayDate, localTodayKey } from "../features/periods/dateUtils";
import {
  indexedDbPeriodRepository,
  type PeriodRepository,
} from "../features/periods/periodRepository";
import {
  indexedDbDailyLogRepository,
  type DailyLogRepository,
} from "../features/periods/dailyLogRepository";
import { predictNextPeriod } from "../features/predictions/predictNextPeriod";
import { readSetting, SETTINGS_CHANGED_EVENT, SHOW_INSIGHTS_PREDICTION } from "../features/settings/settings";
import {
  buildCycleTimeline,
  estimateFertileWindow,
  estimatePmsWindow,
  findPmsPattern,
  MIN_PMS_CYCLES,
  MIN_PMS_LOGS,
  PMS_DAYS,
  SHORT_CYCLE_DAYS,
  timelineOffset,
  type CycleTimeline,
  type DateRange,
  type PmsPattern,
  type WindowStatus,
} from "../features/insights/cycleInsights";

function shortDate(key: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${key}T00:00:00Z`));
}

function rangeText({ start, end }: DateRange): string {
  return start === end
    ? displayDate(start)
    : `${shortDate(start)} – ${shortDate(end)}`;
}

const statusText: Record<WindowStatus, string> = {
  upcoming: "Upcoming",
  current: "Happening now",
  passed: "Passed this cycle",
};

const unavailableText = {
  "no-estimate":
    "Log at least three period start dates to see this. It's based on your next-period estimate.",
  overdue:
    "Your period is later than estimated, so this cycle's dates can't be placed. It will update when you log your next period.",
};

function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

function painText(value: number | null): string {
  return value === null ? "—" : value.toFixed(1);
}

function PatternRows({
  pattern,
}: {
  pattern: Extract<PmsPattern, { kind: "pattern" }>;
}) {
  const rows = [
    {
      label: "Average pain (0–10)",
      before: painText(pattern.averagePain.premenstrual),
      other: painText(pattern.averagePain.other),
    },
    {
      label: "Days with a low mood",
      before: percent(pattern.lowMoodShare.premenstrual),
      other: percent(pattern.lowMoodShare.other),
    },
    {
      label: "Days with low energy",
      before: percent(pattern.lowEnergyShare.premenstrual),
      other: percent(pattern.lowEnergyShare.other),
    },
  ];
  return (
    <>
      <table className="pattern-table">
        <caption>
          Your logs: the {PMS_DAYS} days before a period compared with other
          days outside a period
        </caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Before a period</th>
            <th scope="col">Other days</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.before}</td>
              <td>{row.other}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pattern.commonMoods.length > 0 && (
        <p className="insight-detail">
          Moods you logged most before a period:{" "}
          <strong>{pattern.commonMoods.join(", ")}</strong>.
        </p>
      )}
      <p className="insight-footnote">
        Based on {pattern.premenstrualLogs} logged days before {pattern.cycles}{" "}
        periods and {pattern.otherLogs} other days. Period days are left out of
        both.
      </p>
    </>
  );
}

function Timeline({ timeline }: { timeline: CycleTimeline }) {
  const labels = {
    period: "Period",
    fertile: "Fertile window",
    ovulation: "Estimated ovulation",
    pms: "PMS days",
    "next-period": "Next period range",
  } as const;
  return (
    <section
      className="insight-card timeline-card"
      aria-labelledby="timeline-title"
    >
      <h2 id="timeline-title">This cycle at a glance</h2>
      <div className="cycle-track" aria-hidden="true">
        {timeline.segments.map((segment) => {
          const left = timelineOffset(timeline, segment.start);
          const width =
            timelineOffset(timeline, segment.end) - left + 100 / timeline.days;
          return (
            <span
              key={segment.kind}
              className={`cycle-segment ${segment.kind}`}
              style={{ left: `${left}%`, width: `${width}%` }}
            />
          );
        })}
        {timeline.today && (
          <span
            className="cycle-today"
            style={{
              left: `${timelineOffset(timeline, timeline.today) + 50 / timeline.days}%`,
            }}
          />
        )}
      </div>
      <div className="cycle-track-ends" aria-hidden="true">
        <span>{shortDate(timeline.start)}</span>
        <span>{shortDate(timeline.end)}</span>
      </div>
      <ul className="cycle-legend">
        {timeline.segments.map((segment) => (
          <li key={segment.kind}>
            <span
              className={`legend-swatch ${segment.kind}`}
              aria-hidden="true"
            />
            {labels[segment.kind]}: {rangeText(segment)}
          </li>
        ))}
        {timeline.today && (
          <li>
            <span className="legend-swatch today" aria-hidden="true" />
            Today: {displayDate(timeline.today)}
          </li>
        )}
      </ul>
    </section>
  );
}

export function InsightsPage({
  periodRepository = indexedDbPeriodRepository,
  dailyLogRepository = indexedDbDailyLogRepository,
  today = localTodayKey(),
}: {
  periodRepository?: PeriodRepository;
  dailyLogRepository?: DailyLogRepository;
  today?: string;
}) {
  const [periods, setPeriods] = useState<PeriodRecord[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showPrediction, setShowPrediction] = useState(() => readSetting(SHOW_INSIGHTS_PREDICTION, true));

  useEffect(() => {
    let active = true;
    Promise.all([periodRepository.list(), dailyLogRepository.list()])
      .then(([storedPeriods, storedLogs]) => {
        if (!active) return;
        setPeriods(storedPeriods);
        setLogs(storedLogs);
      })
      .catch(() => {
        if (active)
          setError("Unable to load your records. Try reloading the page.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [periodRepository, dailyLogRepository]);

  const prediction = useMemo(
    () => predictNextPeriod(periods, today),
    [periods, today],
  );
  const fertile = estimateFertileWindow(prediction, today);
  const pms = estimatePmsWindow(prediction, today);
  const pattern = useMemo(
    () => findPmsPattern(periods, logs, today),
    [periods, logs, today],
  );
  const timeline = buildCycleTimeline(periods, prediction, today);

  useEffect(() => {
    const refresh = () => setShowPrediction(readSetting(SHOW_INSIGHTS_PREDICTION, true));
    window.addEventListener(SETTINGS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, refresh);
  }, []);

  return (
    <div className="page insights-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR INSIGHTS</p>
          <h1>Know what's coming</h1>
          <p className="page-subtitle">
            Estimates from your own period dates and daily logs, calculated on
            this device.
          </p>
        </div>
      </div>

      {loading ? (
        <p role="status">Loading your records…</p>
      ) : error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : (
        <>
          {showPrediction && timeline && <Timeline timeline={timeline} />}

          {showPrediction && <div className="insight-grid">
            <section className="insight-card" aria-labelledby="fertile-title">
              <span className="insight-icon fertile" aria-hidden="true">
                <Flower2 size={22} />
              </span>
              <p className="calendar-caption">FERTILE WINDOW</p>
              {fertile.kind === "estimate" ? (
                <>
                  <h2 id="fertile-title">{rangeText(fertile.likely)}</h2>
                  <p className={`insight-status ${fertile.status}`}>
                    {statusText[fertile.status]}
                  </p>
                  <p className="insight-detail">
                    Estimated ovulation around{" "}
                    <strong>{displayDate(fertile.ovulationDate)}</strong>.
                    Allowing for your cycle's variation, the window could fall
                    anywhere from {rangeText(fertile.possible)}.
                  </p>
                  {fertile.cautions.includes("short-cycle") && (
                    <p className="insight-caution">
                      Your cycles are shorter than {SHORT_CYCLE_DAYS} days,
                      which makes this estimate less reliable.
                    </p>
                  )}
                  {fertile.cautions.includes("low-confidence") && (
                    <p className="insight-caution">
                      Your recent cycles vary a lot, so treat these dates as
                      rough.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <h2 id="fertile-title">Not available yet</h2>
                  <p className="insight-detail">
                    {unavailableText[fertile.reason]}
                  </p>
                </>
              )}
              <p className="insight-disclaimer">
                <Info size={14} aria-hidden="true" /> Estimated from period
                dates only, assuming ovulation about 14 days before your next
                period. It is <strong>not birth control</strong> and can't
                confirm fertility. If you're trying to conceive or avoid
                pregnancy, talk to a clinician.
              </p>
            </section>

            <section className="insight-card" aria-labelledby="pms-title">
              <span className="insight-icon pms" aria-hidden="true">
                <CloudRain size={22} />
              </span>
              <p className="calendar-caption">PMS</p>
              {pms.kind === "estimate" ? (
                <>
                  <h2 id="pms-title">{rangeText(pms.likely)}</h2>
                  <p className={`insight-status ${pms.status}`}>
                    {statusText[pms.status]}
                  </p>
                  <p className="insight-detail">
                    The {PMS_DAYS} days before your next estimated period. It
                    could start as early as {displayDate(pms.possible.start)}.
                  </p>
                </>
              ) : (
                <>
                  <h2 id="pms-title">Not available yet</h2>
                  <p className="insight-detail">
                    {unavailableText[pms.reason]}
                  </p>
                </>
              )}

              <h3 className="insight-subheading">Your pattern</h3>
              {pattern.kind === "pattern" ? (
                <PatternRows pattern={pattern} />
              ) : (
                <p className="insight-detail">
                  Log how you feel in the days before your period to see your
                  pattern. You need at least {MIN_PMS_LOGS} logged days before{" "}
                  {MIN_PMS_CYCLES} different periods, and {MIN_PMS_LOGS} other
                  days outside a period. So far: {pattern.premenstrualLogs} days
                  before {pattern.cycles} period
                  {pattern.cycles === 1 ? "" : "s"}, {pattern.otherLogs} other
                  days.{" "}
                  <Link to="/calendar" className="text-link">
                    <CalendarDays size={15} aria-hidden="true" /> Open the
                    calendar
                  </Link>
                </p>
              )}
              <p className="insight-disclaimer">
                <Info size={14} aria-hidden="true" /> A pattern in your own
                logs, not a diagnosis. If symptoms before your period disrupt
                daily life, talk to a clinician.
              </p>
            </section>
          </div>}
        </>
      )}
    </div>
  );
}
