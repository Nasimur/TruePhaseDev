import {
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  HeartPulse,
  LockKeyhole,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DailyLog, Flow, Mood, PeriodRecord } from "../models/types";
import { displayDate } from "../features/periods/dateUtils";
import { indexedDbDailyLogRepository } from "../features/periods/dailyLogRepository";
import { indexedDbPeriodRepository } from "../features/periods/periodRepository";
import { predictNextPeriod } from "../features/predictions/predictNextPeriod";
import { useLocalTodayKey } from "../features/periods/useLocalTodayKey";

const quickMoods: Mood[] = ["happy", "sad", "neutral", "calm", "anxious", "irritable"];
const quickFlows: Flow[] = ["none", "spotting", "light", "medium", "heavy"];
const blankTodayLog = (date: string): DailyLog => ({ date, painLevel: null, moods: [], energy: null, flow: null, notes: null });

function QuickCheckIn({ today }: { today: string }) {
  const [log, setLog] = useState(() => blankTodayLog(today));
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    let active = true;
    setLoaded(false);
    indexedDbDailyLogRepository.getByDate(today).then((value) => { if (active) setLog(value ?? blankTodayLog(today)); }).catch(() => undefined).finally(() => { if (active) setLoaded(true); });
    const refresh = () => indexedDbDailyLogRepository.getByDate(today).then((value) => { if (active) setLog(value ?? blankTodayLog(today)); }).catch(() => undefined);
    window.addEventListener("truephase-daily-log-changed", refresh);
    return () => { active = false; window.removeEventListener("truephase-daily-log-changed", refresh); };
  }, [today]);
  function update(patch: Partial<DailyLog>) {
    const next = { ...log, ...patch };
    setLog(next); setSaved(false);
    saveQueue.current = saveQueue.current.then(() => indexedDbDailyLogRepository.save(next)).then(() => {
      window.dispatchEvent(new Event("truephase-daily-log-changed"));
      setSaved(true); window.setTimeout(() => setSaved(false), 1800);
    }).catch(() => setSaved(false));
  }
  return <section className="quick-checkin-card" aria-labelledby="checkin-title">
    <div className="checkin-heading"><div><p className="calendar-caption">A MOMENT FOR YOU</p><h2 id="checkin-title">Today's check-in</h2></div><span className={`checkin-saved${saved ? " visible" : ""}`} role="status">{saved && <><Check size={13} aria-hidden="true" /> Saved</>}</span></div>
    <fieldset aria-label="Today's quick check-in" disabled={!loaded}>
      <p className="checkin-label">Mood</p>
      <div className="checkin-pills mood-pills">{quickMoods.map((mood) => <button key={mood} type="button" aria-pressed={log.moods.includes(mood)} className={log.moods.includes(mood) ? "selected" : ""} onClick={() => update({ moods: log.moods.includes(mood) ? log.moods.filter((item) => item !== mood) : [...log.moods, mood] })}>{mood}</button>)}</div>
      <p className="checkin-label">Flow</p>
      <div className="checkin-pills flow-pills">{quickFlows.map((flow) => <button key={flow} type="button" aria-pressed={log.flow === flow} className={log.flow === flow ? "selected" : ""} onClick={() => update({ flow: log.flow === flow ? null : flow })}>{flow}</button>)}</div>
      <div className="checkin-pain"><label htmlFor="checkin-pain">Pain level</label><output htmlFor="checkin-pain">{log.painLevel ?? "—"}</output><input id="checkin-pain" type="range" min="0" max="10" step="1" value={log.painLevel ?? 0} onChange={(event) => update({ painLevel: Number(event.target.value) })} /></div>
    </fieldset>
  </section>;
}

export function OverviewPage() {
  const today = useLocalTodayKey();
  const [periods, setPeriods] = useState<PeriodRecord[]>([]);
  const [periodNotice, setPeriodNotice] = useState("");
  const [startingPeriod, setStartingPeriod] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => indexedDbPeriodRepository.list().then((records) => { if (active) setPeriods(records); }).catch(() => undefined);
    void refresh();
    window.addEventListener("truephase-periods-changed", refresh);
    return () => { active = false; window.removeEventListener("truephase-periods-changed", refresh); };
  }, []);
  const prediction = useMemo(() => predictNextPeriod(periods, today), [periods, today]);
  const currentStart = [...periods].filter((period) => period.startDate <= today).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const cycleDay = currentStart ? Math.max(1, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${currentStart.startDate}T00:00:00Z`)) / 86_400_000) + 1) : null;
  const daysUntilNext = prediction.kind === "estimate" ? Math.round((Date.parse(`${prediction.nextStartDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null;
  const ongoingPeriod = periods.find((period) => period.endDate === null);
  const startedToday = periods.find((period) => period.startDate === today);
  const periodIncludingToday = periods.find((period) => period.startDate <= today && (period.endDate === null || period.endDate >= today));

  async function startPeriodToday() {
    if (startingPeriod || ongoingPeriod || startedToday || periodIncludingToday) return;
    setStartingPeriod(true);
    setPeriodNotice("");
    try {
      await indexedDbPeriodRepository.save({ id: crypto.randomUUID(), startDate: today, endDate: null });
      setPeriods(await indexedDbPeriodRepository.list());
      window.dispatchEvent(new Event("truephase-periods-changed"));
      setPeriodNotice("Period start saved for today.");
    } catch (error) {
      setPeriodNotice(error instanceof Error ? error.message : "Unable to save this period start.");
    } finally {
      setStartingPeriod(false);
    }
  }

  return (
    <div className="page overview-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR OVERVIEW</p>
          <h1>
            Welcome to your space <span aria-hidden="true">✳</span>
          </h1>
          <p className="page-subtitle">
            A calm place to get to know your cycle, one day at a time.
          </p>
        </div>
        <span className="date-pill">
          <CalendarDays size={17} aria-hidden="true" />{" "}
          {new Intl.DateTimeFormat("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(`${today}T00:00:00Z`))}
        </span>
      </div>

      {periods.length === 0 ? <section className="hero-card" aria-labelledby="hero-title">
        <div className="hero-content">
          <span className="hero-kicker">
            <Sparkles size={15} aria-hidden="true" /> A FRESH START
          </span>
          <h2 id="hero-title">Your journey starts here.</h2>
          <p>
            TruePhase gives you a simple home for your cycle notes. Your
            calendar and insights will come together as you add your own
            records.
          </p>
          <Link to="/calendar" className="primary-button">
            Explore the calendar <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="sun-disc">
            <HeartPulse size={62} strokeWidth={1.15} />
          </div>
          <span className="art-sparkle art-sparkle-one">✳</span>
          <span className="art-sparkle art-sparkle-two">✧</span>
        </div>
      </section> : <section className="cycle-status-hero" aria-labelledby="cycle-status-title">
        <div className="cycle-status-copy">
          <span className="hero-kicker"><Sparkles size={15} aria-hidden="true" /> YOUR CURRENT CYCLE</span>
          <h2 id="cycle-status-title">Your cycle, at a glance.</h2>
          <p>Personal context from the period dates you have recorded.</p>
        </div>
        <div className="cycle-status-metrics">
          <div><span>Cycle day</span><strong>{cycleDay ?? "—"}</strong></div>
          <div><span>Next period</span><strong>{daysUntilNext === null ? "Building estimate" : daysUntilNext > 0 ? `In ${daysUntilNext} days` : daysUntilNext === 0 ? "Estimated today" : "Estimate overdue"}</strong></div>
        </div>
        <div className="cycle-status-action">
          {ongoingPeriod ? <span className="active-period-pill" role="status">Period in progress · started {displayDate(ongoingPeriod.startDate)}</span> : startedToday ? <span className="active-period-pill" role="status">Period started today</span> : periodIncludingToday ? <span className="active-period-pill" role="status">Period recorded through today</span> : <button className="primary-button" type="button" onClick={startPeriodToday} disabled={startingPeriod}>{startingPeriod ? "Saving…" : "Period started today"}</button>}
          {periodNotice && <p className="cycle-status-notice" role="status">{periodNotice}</p>}
        </div>
      </section>}

      <div className="section-heading">
        <h2>Make it yours</h2>
        <p>Everything in one thoughtful place.</p>
      </div>
      <div className="feature-grid">
        <Link to="/calendar" className="feature-card">
          <span className="feature-icon peach">
            <CalendarDays size={25} strokeWidth={1.7} />
          </span>
          <span className="feature-title">
            Your calendar <ArrowRight size={17} aria-hidden="true" />
          </span>
          <span className="feature-description">
            See your cycle at a glance and keep track of important dates.
          </span>
        </Link>
        <Link to="/insights" className="feature-card">
          <span className="feature-icon lavender">
            <ChartNoAxesCombined size={25} strokeWidth={1.7} />
          </span>
          <span className="feature-title">
            Your insights <ArrowRight size={17} aria-hidden="true" />
          </span>
          <span className="feature-description">
            Find patterns in your records as your history grows.
          </span>
        </Link>
      </div>

      <QuickCheckIn today={today} />

      <div className="privacy-note">
        <LockKeyhole size={18} aria-hidden="true" />
        <p>
          <strong>Made with privacy in mind.</strong> Period entries stay in
          this browser on this device and are not sent to a server.
        </p>
      </div>
    </div>
  );
}
