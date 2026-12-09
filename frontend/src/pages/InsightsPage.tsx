import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChartNoAxesCombined, CloudRain, Flower2, Info } from "lucide-react";

import type { DailyLog, PeriodRecord } from "../models/types";
import { displayDate } from "../features/periods/dateUtils";
import { useLocalTodayKey } from "../features/periods/useLocalTodayKey";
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
  buildPmsComparisonBars,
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

function PatternRows({ pattern, bars }: {
  pattern: Extract<PmsPattern, { kind: "pattern" }>;
  bars: NonNullable<ReturnType<typeof buildPmsComparisonBars>>;
}) {
  const rows = [
    ...bars.moods.map((item) => ({ label: `${item.label} mood`, before: item.premenstrual, other: item.other })),
    { label: "Elevated pain (5–10)", before: bars.elevatedPain.premenstrual, other: bars.elevatedPain.other },
    ...bars.energy.map((item) => ({ label: item.label, before: item.premenstrual, other: item.other })),
  ];
  const summaryRows = [
    { label: "Average pain (0–10)", before: painText(pattern.averagePain.premenstrual), other: painText(pattern.averagePain.other) },
    { label: "Days with a low mood", before: percent(pattern.lowMoodShare.premenstrual), other: percent(pattern.lowMoodShare.other) },
    { label: "Days with low energy", before: percent(pattern.lowEnergyShare.premenstrual), other: percent(pattern.lowEnergyShare.other) },
  ];
  return (
    <>
      <table className="pattern-table">
        <caption>Your logs: the {PMS_DAYS} days before a period compared with other days outside a period</caption>
        <thead><tr><th scope="col">Measure</th><th scope="col">Before a period</th><th scope="col">Other days</th></tr></thead>
        <tbody>{summaryRows.map((row) => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.before}</td><td>{row.other}</td></tr>)}</tbody>
      </table>
      <div className="pattern-key"><span><i className="pms-key" /> Before a period</span><span><i className="rest-key" /> Rest of cycle</span></div>
      <div className="pattern-bars" aria-label="Symptom comparison percentages">
        {rows.map((row) => <div className="pattern-bar-row" key={row.label}>
          <span className="pattern-bar-label">{row.label}</span>
          <div className="paired-bars">
            <div className="paired-bar-track" role="img" aria-label={`${row.label}: before a period ${percent(row.before)}`}><span className="paired-bar pms" style={{ width: `${Math.max(0, (row.before ?? 0) * 100)}%` }} aria-hidden="true" /></div>
            <div className="paired-bar-track" role="img" aria-label={`${row.label}: rest of cycle ${percent(row.other)}`}><span className="paired-bar rest" style={{ width: `${Math.max(0, (row.other ?? 0) * 100)}%` }} aria-hidden="true" /></div>
          </div>
          <span className="paired-values">{percent(row.before)} <span>·</span> {percent(row.other)}</span>
        </div>)}
      </div>
      <p className="pattern-average">Average pain (0–10): <strong>{painText(pattern.averagePain.premenstrual)}</strong> before a period · <strong>{painText(pattern.averagePain.other)}</strong> rest of cycle</p>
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

function CycleLengthTrend({ periods }: { periods: PeriodRecord[] }) {
  const starts = [...new Set(periods.map((period) => period.startDate))].sort();
  const cycles = starts.slice(1).map((next, index) => {
    const start = starts[index]!;
    const days = Math.round((Date.parse(`${next}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
    const endDate = new Date(`${next}T00:00:00Z`); endDate.setUTCDate(endDate.getUTCDate() - 1);
    return { start, next, end: endDate.toISOString().slice(0, 10), days };
  }).filter((cycle) => cycle.days > 0).slice(-12);
  const average = cycles.length ? cycles.reduce((sum, cycle) => sum + cycle.days, 0) / cycles.length : 0;
  const min = Math.max(0, Math.floor((Math.min(...cycles.map((cycle) => cycle.days), average) - 5) / 5) * 5);
  const max = Math.ceil((Math.max(...cycles.map((cycle) => cycle.days), average) + 5) / 5) * 5;
  const x0 = 58, x1 = 742, y0 = 28, y1 = 208;
  const y = (value: number) => y1 - ((value - min) / Math.max(1, max - min)) * (y1 - y0);
  const x = (index: number) => cycles.length < 2 ? (x0 + x1) / 2 : x0 + index * ((x1 - x0) / (cycles.length - 1));
  const fmt = (key: string, withYear = false) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" as const } : {}), timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
  return <section className="insight-card cycle-trend-card" aria-labelledby="cycle-trend-title">
    <div className="cycle-trend-heading"><div><p className="calendar-caption">YOUR HISTORY</p><h2 id="cycle-trend-title">Cycle length trend</h2></div>
      {cycles.length > 0 && <span className="average-badge">Avg: {Math.round(average)} days</span>}</div>
    {cycles.length < 2 ? <div className="trend-empty"><ChartNoAxesCombined size={24} aria-hidden="true"/><p>Record {Math.max(0, 3 - starts.length)} more period {Math.max(0, 3 - starts.length) === 1 ? "start" : "starts"} to unlock your cycle length trend.</p></div> : <div className="cycle-trend-scroll"><svg className="cycle-trend-chart" viewBox="0 0 760 260" role="img" aria-label={`Cycle lengths across ${cycles.length} completed cycles. Average ${Math.round(average)} days.`}>
      {[min, min + (max-min)/4, min + (max-min)/2, min + 3*(max-min)/4, max].map((tick) => <g key={tick}><line x1={x0} x2={x1} y1={y(tick)} y2={y(tick)} className="chart-gridline"/><text x={x0-12} y={y(tick)+4} textAnchor="end" className="chart-axis-label">{Math.round(tick)}</text></g>)}
      <line x1={x0} x2={x1} y1={y(average)} y2={y(average)} className="chart-average-line"/>
      <polyline points={cycles.map((cycle, index) => `${x(index)},${y(cycle.days)}`).join(" ")} className="chart-cycle-line"/>
      {cycles.map((cycle, index) => <g key={cycle.start}><circle cx={x(index)} cy={y(cycle.days)} r="5" className="chart-cycle-node" tabIndex={0} role="img" aria-label={`${fmt(cycle.start, true)} to ${fmt(cycle.end, true)}: ${cycle.days} days`}><title>{fmt(cycle.start, true)} – {fmt(cycle.end, true)} · {cycle.days} days</title></circle>{(index % Math.ceil(cycles.length / 6) === 0 || index === cycles.length - 1) && <text x={x(index)} y="235" textAnchor="middle" className="chart-axis-label">{fmt(cycle.start)}</text>}</g>)}
    </svg></div>}
    <p className="chart-footnote">Each point measures the days between consecutive recorded period starts.</p>
  </section>;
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
      <div className="cycle-track" role="group" aria-label="Cycle timeline">
        {timeline.segments.map((segment) => {
          const left = timelineOffset(timeline, segment.start);
          const width =
            timelineOffset(timeline, segment.end) - left + 100 / timeline.days;
          return (
            <span
              key={segment.kind}
              className={`cycle-segment ${segment.kind}`}
              style={{ left: `${left}%`, width: `${width}%` }}
              tabIndex={0}
              title={`${labels[segment.kind]}: ${rangeText(segment)}`}
              aria-label={`${labels[segment.kind]}: ${rangeText(segment)}`}
            />
          );
        })}
        {timeline.today && (
          <span
            className="cycle-today"
            style={{
              left: `${timelineOffset(timeline, timeline.today) + 50 / timeline.days}%`,
            }}
            title={`Today: ${displayDate(timeline.today)}`}
            aria-label={`Today: ${displayDate(timeline.today)}`}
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
  today: providedToday,
}: {
  periodRepository?: PeriodRepository;
  dailyLogRepository?: DailyLogRepository;
  today?: string;
}) {
  const localToday = useLocalTodayKey();
  const today = providedToday ?? localToday;
  const [periods, setPeriods] = useState<PeriodRecord[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showPrediction, setShowPrediction] = useState(() => readSetting(SHOW_INSIGHTS_PREDICTION, true));

  useEffect(() => {
    let active = true;
    const refresh = () => Promise.all([periodRepository.list(), dailyLogRepository.list()])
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
    void refresh();
    window.addEventListener("truephase-periods-changed", refresh);
    window.addEventListener("truephase-daily-log-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("truephase-periods-changed", refresh);
      window.removeEventListener("truephase-daily-log-changed", refresh);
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
  const comparisonBars = useMemo(() => buildPmsComparisonBars(periods, logs, today), [periods, logs, today]);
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
          {showPrediction && timeline && <Timeline key={`${timeline.start}-${timeline.end}-${timeline.today ?? ""}`} timeline={timeline} />}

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
              {pattern.kind === "pattern" && comparisonBars ? (
                <PatternRows pattern={pattern} bars={comparisonBars} />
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
          <CycleLengthTrend periods={periods} />
        </>
      )}
    </div>
  );
}
