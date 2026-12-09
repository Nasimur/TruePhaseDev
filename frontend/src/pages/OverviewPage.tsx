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
import { useEffect, useRef, useState } from "react";
import type { DailyLog, Flow, Mood } from "../models/types";
import { localTodayKey } from "../features/periods/dateUtils";
import { indexedDbDailyLogRepository } from "../features/periods/dailyLogRepository";

const quickMoods: Mood[] = ["happy", "sad", "neutral", "calm", "anxious", "irritable"];
const quickFlows: Flow[] = ["none", "spotting", "light", "medium", "heavy"];
const blankTodayLog = (date: string): DailyLog => ({ date, painLevel: null, moods: [], energy: null, flow: null, notes: null });

function QuickCheckIn() {
  const today = localTodayKey();
  const [log, setLog] = useState(() => blankTodayLog(today));
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    let active = true;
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
          }).format(new Date())}
        </span>
      </div>

      <section className="hero-card" aria-labelledby="hero-title">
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
      </section>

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

      <QuickCheckIn />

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
