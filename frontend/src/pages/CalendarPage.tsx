import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Trash2,
} from "lucide-react";
import type { DailyLog, PeriodRecord } from "../models/types";
import { DailyLogForm } from "../features/dailyLogs/DailyLogForm";
import { YearView } from "../features/periods/YearView";
import { indexedDbDailyLogRepository } from "../features/periods/dailyLogRepository";
import { useLocalTodayKey } from "../features/periods/useLocalTodayKey";
import {
  dateKey,
  displayDate,
  monthDates,
  monthForKey,
  shiftedMonth,
} from "../features/periods/dateUtils";
import {
  indexedDbPeriodRepository,
  PeriodValidationError,
  type PeriodRepository,
} from "../features/periods/periodRepository";
import {
  validatePeriod,
  type PeriodFormErrors,
} from "../features/periods/periodValidation";
import { predictNextPeriod } from "../features/predictions/predictNextPeriod";
import { readSetting, SHOW_CALENDAR_PREDICTION, SETTINGS_CHANGED_EVENT } from "../features/settings/settings";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const emptyForm = { id: null as string | null, startDate: "", endDate: "" };
type FormState = typeof emptyForm;

function coveringPeriod(date: string, records: PeriodRecord[], today: string) {
  return records.find(
    (record) => record.startDate <= date && date <= (record.endDate ?? today),
  );
}

function compactLogDate(key: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
}

function PredictionVisual() {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    const y = ((event.clientY - bounds.top) / bounds.height) * 2 - 1;
    setTilt({ x: Math.max(-10, Math.min(10, -y * 10)), y: Math.max(-10, Math.min(10, x * 10)) });
  }
  return (
    <div
      className="prediction-visual"
      aria-hidden="true"
      onPointerMove={move}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
      style={{ transform: `perspective(420px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
    >
      <svg viewBox="0 0 88 88" role="presentation">
        <defs>
          <linearGradient id="visual-tile" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff8f1" /><stop offset="1" stopColor="#F6ECE3" />
          </linearGradient>
          <radialGradient id="uterus-clay" cx="34%" cy="22%" r="80%">
            <stop offset="0" stopColor="#ffbdc0" /><stop offset=".42" stopColor="#f28b9c" /><stop offset="1" stopColor="#d94e67" />
          </radialGradient>
          <radialGradient id="ovary-clay" cx="30%" cy="20%" r="85%">
            <stop offset="0" stopColor="#ffd0c9" /><stop offset=".5" stopColor="#ef8e9a" /><stop offset="1" stopColor="#c95268" />
          </radialGradient>
          <linearGradient id="glass-orbit" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".45" stopColor="#fff" stopOpacity=".22" /><stop offset="1" stopColor="#fff" stopOpacity=".72" />
          </linearGradient>
          <radialGradient id="pearl" cx="28%" cy="22%" r="75%">
            <stop offset="0" stopColor="#fff" /><stop offset=".38" stopColor="#fff4df" /><stop offset="1" stopColor="#e85d75" />
          </radialGradient>
          <filter id="soft-shadow" x="-40%" y="-40%" width="180%" height="190%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="blur" /><feOffset dy="3" result="offset" /><feColorMatrix in="offset" type="matrix" values="0 0 0 0 0.36 0 0 0 0 0.16 0 0 0 0 0.2 0 0 0 .25 0" result="shade" /><feMerge><feMergeNode in="shade" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
          <filter id="pearl-glow" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>
        <rect x="5" y="5" width="78" height="78" rx="24" fill="url(#visual-tile)" />
        <ellipse className="prediction-orbit orbit-back" cx="44" cy="44" rx="32" ry="19" fill="none" stroke="url(#glass-orbit)" strokeWidth="3.2" />
        <ellipse className="prediction-orbit orbit-inner" cx="44" cy="44" rx="25" ry="31" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="1.1" />
        <g className="prediction-anatomy" filter="url(#soft-shadow)">
          <path d="M28 34 C24 31 21 31 18 33 C15 36 16 41 19 43 C22 45 26 44 30 41 C30 48 33 54 39 59 L42 62 C43 63 45 63 46 62 L49 59 C55 54 58 48 58 41 C62 44 66 45 69 43 C72 41 73 36 70 33 C67 31 64 31 60 34 C56 31 52 29 48 29 L44 33 L40 29 C36 29 32 31 28 34Z" fill="url(#uterus-clay)" />
          <path d="M31 35 C35 32 39 33 44 37 C49 33 53 32 57 35 C55 40 53 45 52 49 C50 54 47 57 44 59 C41 57 38 54 36 49 C35 45 33 40 31 35Z" fill="#f9a6ad" opacity=".55" />
          <path d="M29 37 C25 39 24 41 22 42 M59 37 C63 39 64 41 66 42" fill="none" stroke="#c94d64" strokeOpacity=".65" strokeWidth="2.2" strokeLinecap="round" />
          <ellipse cx="20" cy="45" rx="4.4" ry="5.5" fill="url(#ovary-clay)" />
          <ellipse cx="68" cy="45" rx="4.4" ry="5.5" fill="url(#ovary-clay)" />
          <path d="M38 35 C40 33 42 33 44 35 C46 33 48 33 50 35" fill="none" stroke="#fff2ef" strokeOpacity=".85" strokeWidth="1.5" strokeLinecap="round" />
        </g>
        <ellipse className="prediction-orbit orbit-front" cx="44" cy="44" rx="32" ry="19" fill="none" stroke="url(#glass-orbit)" strokeWidth="2.2" />
        <circle className="prediction-pearl-glow" cx="70" cy="34" r="6" fill="#e85d75" opacity=".32" filter="url(#pearl-glow)" />
        <circle className="prediction-pearl" cx="70" cy="34" r="4.3" fill="url(#pearl)" stroke="#fff" strokeOpacity=".9" strokeWidth="1.2" />
        <circle className="prediction-phase-pearl pearl-one" cx="18" cy="53" r="2.6" fill="url(#pearl)" stroke="#fff" strokeOpacity=".8" strokeWidth=".8" />
        <circle className="prediction-phase-pearl pearl-two" cx="61" cy="66" r="2.2" fill="url(#pearl)" stroke="#fff" strokeOpacity=".8" strokeWidth=".8" />
        <g className="prediction-next-badge"><rect x="53" y="55" width="27" height="12" rx="6" fill="#fffaf7" fillOpacity=".88" stroke="#fff" strokeOpacity=".9" /><text x="66.5" y="63.2" textAnchor="middle" fill="#a33a50" fontSize="5.2" fontFamily="sans-serif" fontWeight="700" letterSpacing=".45">NEXT</text></g>
        <path d="M22 23 C34 13 54 13 66 23" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export function CalendarPage({
  repository = indexedDbPeriodRepository,
}: {
  repository?: PeriodRepository;
}) {
  const today = useLocalTodayKey();
  const [month, setMonth] = useState(() => monthForKey(today));
  const [view, setView] = useState<"month" | "year">("month");
  const previousToday = useRef(today);
  const [monthDirection, setMonthDirection] = useState<"previous" | "next">("next");
  const [selectedDate, setSelectedDate] = useState(today);
  const [periods, setPeriods] = useState<PeriodRecord[]>([]);
  const [predictionRevision, setPredictionRevision] = useState(0);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<PeriodFormErrors>({});
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPrediction, setShowPrediction] = useState(() => readSetting(SHOW_CALENDAR_PREDICTION, true));
  const [dailyLogs, setDailyLogs] = useState<DailyLog[]>([]);
  const [rangePreview, setRangePreview] = useState<[string, string] | null>(null);
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeTapStart, setRangeTapStart] = useState<string | null>(null);
  const [rangeFormFocus, setRangeFormFocus] = useState(false);
  const dragRef = useRef<{ anchor: string; last: string; pointerId: number; x: number; y: number; active: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const hasFuturePeriodDate = form.startDate > today || Boolean(form.endDate && form.endDate > today);

  useEffect(() => {
    const previous = previousToday.current;
    if (previous !== today) {
      if (dateKey(month).slice(0, 7) === previous.slice(0, 7)) setMonth(monthForKey(today));
      if (selectedDate === previous) setSelectedDate(today);
      previousToday.current = today;
    }
  }, [month, selectedDate, today]);

  const readDailyLogs = useCallback(() => indexedDbDailyLogRepository.list().then(setDailyLogs).catch(() => undefined), []);
  function navigateMonth(next: Date) {
    setMonthDirection(next < month ? "previous" : "next");
    setMonth(next);
  }
  const prediction = useMemo(
    () => predictNextPeriod(periods, today),
    [periods, today],
  );

  useEffect(() => {
    const refresh = () => setShowPrediction(readSetting(SHOW_CALENDAR_PREDICTION, true));
    window.addEventListener(SETTINGS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, refresh);
  }, []);

  useEffect(() => {
    let active = true;
    repository
      .list()
      .then((records) => {
        if (active) setPeriods(records);
      })
      .catch(() => {
        if (active)
          setNotice("Unable to load period records. Try reloading the page.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repository]);

  useEffect(() => {
    const refresh = () => repository.list().then((records) => {
      setPeriods(records);
      setPredictionRevision((revision) => revision + 1);
    }).catch(() => undefined);
    window.addEventListener("truephase-periods-changed", refresh);
    return () => window.removeEventListener("truephase-periods-changed", refresh);
  }, [repository]);

  useEffect(() => {
    void readDailyLogs();
    const refresh = () => void readDailyLogs();
    window.addEventListener("truephase-daily-log-changed", refresh);
    return () => window.removeEventListener("truephase-daily-log-changed", refresh);
  }, [readDailyLogs]);

  const finishRange = useCallback((first: string, second: string) => {
    const safeFirst = first > today ? today : first;
    const safeSecond = second > today ? today : second;
    const [startDate, endDate] = safeFirst <= safeSecond ? [safeFirst, safeSecond] : [safeSecond, safeFirst];
    setSelectedDate(startDate);
    setMonth(monthForKey(startDate));
    setForm({ id: null, startDate, endDate });
    setErrors({});
    setNotice("");
    setRangePreview([startDate, endDate]);
    setRangeFormFocus(true);
    window.setTimeout(() => setRangeFormFocus(false), 1300);
    window.setTimeout(() => setRangePreview(null), 1800);
    document.getElementById("period-start")?.focus({ preventScroll: true });
  }, [today]);

  useEffect(() => {
    const finish = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (drag && drag.pointerId !== event.pointerId) return;
      if (drag?.active) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 500);
        finishRange(drag.anchor, drag.last);
      }
      dragRef.current = null;
      setRangePreview(null);
    };
    const cancel = (event: PointerEvent) => {
      if (dragRef.current && dragRef.current.pointerId !== event.pointerId) return;
      dragRef.current = null; setRangePreview(null);
    };
    const cancelOnBlur = () => { dragRef.current = null; setRangePreview(null); };
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancelOnBlur);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancelOnBlur);
    };
  }, [finishRange]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) {
        if (event.key === "Escape" && (dragRef.current || rangeTapStart)) {
          dragRef.current = null; setRangePreview(null); setRangeTapStart(null); setRangeMode(false);
        }
        return;
      }
      if (event.key === "Escape") {
        dragRef.current = null; setRangePreview(null); setRangeTapStart(null); setRangeMode(false);
      } else if (event.key.toLowerCase() === "t") {
        setSelectedDate(today); navigateMonth(monthForKey(today));
        if (target?.closest(".calendar-day")) window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-calendar-date="${today}"]`)?.focus());
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const d = new Date(`${selectedDate}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + (event.key === "ArrowLeft" ? -1 : 1));
        const next = dateKey(d);
        if (next > today) return;
        setSelectedDate(next); navigateMonth(monthForKey(next));
        if (target?.closest(".calendar-day")) window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-calendar-date="${next}"]`)?.focus());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [month, rangeTapStart, selectedDate, today]);

  function startNew(startDate = "") {
    setForm({ ...emptyForm, startDate });
    setErrors({});
    setNotice("");
  }

  function editPeriod(record: PeriodRecord) {
    setForm({
      id: record.id,
      startDate: record.startDate,
      endDate: record.endDate ?? "",
    });
    setMonth(monthForKey(record.startDate));
    setErrors({
      startDate: record.startDate > today ? "Period dates cannot be in the future." : undefined,
      endDate: record.endDate && record.endDate > today ? "Period dates cannot be in the future." : undefined,
    });
    setNotice("");
  }

  function selectDate(key: string, shiftKey = false) {
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    if (shiftKey) {
      const anchor = rangeTapStart ?? selectedDate;
      if (anchor !== key) finishRange(anchor, key > today ? today : key);
      setRangeTapStart(null);
      return;
    }
    if (rangeMode) {
      if (!rangeTapStart && key > today) {
        setSelectedDate(key); navigateMonth(monthForKey(key)); startNew(); return;
      }
      if (!rangeTapStart) { setRangeTapStart(key); setRangePreview([key, key]); }
      else { finishRange(rangeTapStart, key > today ? today : key); setRangeTapStart(null); setRangeMode(false); }
      return;
    }
    if (key > today) {
      setSelectedDate(key);
      navigateMonth(monthForKey(key));
      startNew();
      return;
    }
    setSelectedDate(key);
    const record = coveringPeriod(key, periods, today);
    if (record) editPeriod(record);
    else {
      startNew(key);
      setMonth(monthForKey(key));
    }
  }

  function startPointerRange(event: ReactPointerEvent<HTMLButtonElement>, key: string) {
    if (key > today || event.button !== 0 || event.target instanceof HTMLInputElement || rangeMode) return;
    dragRef.current = { anchor: key, last: key, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
  }
  function movePointerRange(event: ReactPointerEvent<HTMLButtonElement>, key: string) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (key > today) key = today;
    if (!drag.active && (key !== drag.anchor || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 6)) drag.active = true;
    if (drag.active) {
      if (event.cancelable) event.preventDefault();
      drag.last = key;
      const range: [string, string] = drag.anchor <= key ? [drag.anchor, key] : [key, drag.anchor];
      setRangePreview(range);
    }
  }

  async function submitPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate: PeriodRecord = {
      id: form.id ?? crypto.randomUUID(),
      startDate: form.startDate,
      endDate: form.endDate || null,
    };
    const nextErrors = validatePeriod(candidate, periods);
    if (candidate.startDate > today) nextErrors.startDate = "Period dates cannot be in the future.";
    if (candidate.endDate && candidate.endDate > today) nextErrors.endDate = "Period dates cannot be in the future.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      await repository.save(candidate);
      setPeriods(await repository.list());
      setPredictionRevision((revision) => revision + 1);
      window.dispatchEvent(new Event("truephase-periods-changed"));
      setMonth(monthForKey(candidate.startDate));
      setForm({
        id: candidate.id,
        startDate: candidate.startDate,
        endDate: candidate.endDate ?? "",
      });
      setNotice(
        form.id
          ? "Period updated and saved on this device."
          : "Period added and saved on this device.",
      );
    } catch (error) {
      setNotice(
        error instanceof PeriodValidationError
          ? error.message
          : "Unable to save this period. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function removePeriod() {
    if (!form.id) return;
    setSaving(true);
    try {
      await repository.remove(form.id);
      setPeriods(await repository.list());
      setPredictionRevision((revision) => revision + 1);
      window.dispatchEvent(new Event("truephase-periods-changed"));
      setForm(emptyForm);
      setErrors({});
      setNotice("Period removed from this device.");
    } catch {
      setNotice("Unable to remove this period. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(month);
  const visiblePeriods = [...periods]
    .filter((record) => {
      const first = dateKey(
        new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1)),
      );
      const last = dateKey(
        new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)),
      );
      return record.startDate <= last && (record.endDate ?? today) >= first;
    })
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const loggedDates = useMemo(() => new Set(dailyLogs.filter((log) => log.moods.length > 0 || log.painLevel !== null || log.energy !== null || log.flow !== null || Boolean(log.notes?.trim())).map((log) => log.date)), [dailyLogs]);
  const newestDailyLogs = useMemo(() => [...dailyLogs].sort((a, b) => b.date.localeCompare(a.date)), [dailyLogs]);

  function openLoggedDay(key: string) {
    setSelectedDate(key);
    navigateMonth(monthForKey(key));
    setForm(emptyForm);
    setErrors({});
    setNotice("");
  }

  return (
    <div className="page calendar-page">
      <div className="page-heading calendar-page-heading">
        <div>
          <p className="eyebrow">YOUR CALENDAR</p>
          <h1>Keep your cycle in view</h1>
          <p className="page-subtitle">
            Explore the month, manage period dates, and log how each day felt.
          </p>
        </div>
      </div>

      <div className="demo-banner" role="note">
        <CalendarDays size={18} aria-hidden="true" />
        <span>
          <strong>Private by design.</strong> Your period records stay in this
          browser on this device.
        </span>
      </div>

      {!loading && showPrediction && (
        <section className="prediction-card" key={`${predictionRevision}:${periods.map((period) => `${period.id}:${period.startDate}:${period.endDate ?? ""}`).join("|")}`} aria-labelledby="prediction-title">
          <PredictionVisual />
          <div className="prediction-copy prediction-reveal">
            <p className="calendar-caption">NEXT PERIOD ESTIMATE</p>
            {prediction.kind === "estimate" ? (
              <>
                <h2 id="prediction-title">
                  {prediction.overdue
                    ? `Estimated for ${displayDate(prediction.nextStartDate)}`
                    : `${displayDate(prediction.uncertainty.earliestStartDate)}–${displayDate(prediction.uncertainty.latestStartDate)}`}
                </h2>
                <p>
                  Most likely on {displayDate(prediction.nextStartDate)} ·{" "}
                  <span className={`confidence-badge ${prediction.confidence.level}`}>{prediction.confidence.level} confidence</span> · based on{" "}
                  {prediction.cyclesUsed} recent cycles
                  {prediction.overdue ? ". This estimate is now overdue." : "."}
                </p>
              </>
            ) : (
              <>
                <h2 id="prediction-title">Keep tracking to see an estimate</h2>
                <p>
                  {prediction.reason === "inconsistent-records"
                    ? "Your saved history needs attention before an estimate can be calculated."
                    : prediction.reason === "ongoing-only"
                      ? "Add two more period starts to calculate your first estimate."
                      : `Add ${prediction.cyclesNeeded ?? 2} more cycle${prediction.cyclesNeeded === 1 ? "" : "s"} to calculate a date range.`}
                </p>
              </>
            )}
          </div>
          <p className="prediction-disclaimer">
            Estimate only—not for contraception or medical diagnosis.
          </p>
        </section>
      )}

      <div className="calendar-layout">
        <section className="calendar-card" data-month-direction={monthDirection} aria-label="Period calendar">
          <div className="calendar-toolbar">
            <div>
              <div className="calendar-caption-row">
                <p className="calendar-caption">{view === "month" ? "MONTHLY VIEW" : "YEARLY VIEW"}</p>
                <div className="view-toggle" role="group" aria-label="Calendar view">
                  <button type="button" aria-pressed={view === "month"} onClick={() => setView("month")}>Month</button>
                  <button type="button" aria-pressed={view === "year"} onClick={() => setView("year")}>Year</button>
                </div>
              </div>
              <h2>{view === "month" ? monthLabel : month.getUTCFullYear()}</h2>
            </div>
            <div className="calendar-controls">
              <button
                type="button"
                className="icon-button"
                aria-label={view === "month" ? "Previous month" : "Previous year"}
                onClick={() => navigateMonth(shiftedMonth(month, view === "month" ? -1 : -12))}
              >
                <ChevronLeft size={19} />
              </button>
              <button
                type="button"
                className="today-button"
                onClick={() => navigateMonth(monthForKey(today))}
              >
                Today
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={view === "month" ? "Next month" : "Next year"}
                onClick={() => navigateMonth(shiftedMonth(month, view === "month" ? 1 : 12))}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          </div>

          {view === "year" ? (
            <YearView
              year={month.getUTCFullYear()}
              periods={periods}
              loggedDates={loggedDates}
              prediction={showPrediction ? prediction : null}
              today={today}
              onOpenMonth={(next) => { navigateMonth(next); setView("month"); }}
            />
          ) : (
          <div className="calendar-grid" key={`${dateKey(month)}:${periods.map((period) => `${period.id}:${period.startDate}:${period.endDate ?? ""}`).join("|")}`} role="grid" aria-label={monthLabel}>
            {weekdays.map((day) => (
              <span key={day} className="weekday" role="columnheader">
                {day}
              </span>
            ))}
            {monthDates(month).map((date) => {
              const key = dateKey(date);
              const record = coveringPeriod(key, periods, today);
              const isPeriodStart = Boolean(record && key === record.startDate);
              const periodEnd = record?.endDate ?? (record ? today : null);
              const isPeriodEnd = Boolean(record && key === periodEnd);
              const isSingleDay = isPeriodStart && isPeriodEnd;
              const estimated =
                showPrediction &&
                prediction.kind === "estimate" &&
                key >= prediction.uncertainty.earliestStartDate &&
                key <= prediction.uncertainty.latestStartDate;
              const estimatedStart =
                showPrediction &&
                prediction.kind === "estimate" &&
                key === prediction.nextStartDate;
              const outside = date.getUTCMonth() !== month.getUTCMonth();
              const selected = key === selectedDate;
              const fullLabel = new Intl.DateTimeFormat("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
                timeZone: "UTC",
              }).format(date);
              const hasLog = loggedDates.has(key);
              const inPreview = Boolean(rangePreview && key >= rangePreview[0] && key <= rangePreview[1]);
              return (
                <button
                  key={key}
                  data-calendar-date={key}
                  type="button"
                  role="gridcell"
                  aria-label={`${fullLabel}${record ? ", recorded period" : estimatedStart ? ", most likely estimated period start" : estimated ? ", within estimated period start range" : ""}${hasLog ? ", has daily log" : ""}${key > today ? ", future date; period records are limited to today or earlier" : ""}`}
                  aria-selected={selected}
                  className={`calendar-day${outside ? " outside" : ""}${key > today ? " future" : ""}${estimated && !record ? " estimated" : ""}${estimatedStart && !record ? " estimated-start" : ""}${record ? " recorded" : ""}${isPeriodStart ? " period-start" : ""}${isPeriodEnd ? " period-end" : ""}${isSingleDay ? " period-single-day" : ""}${key === today ? " today" : ""}${selected ? " selected" : ""}${hasLog ? " has-log" : ""}${inPreview ? " range-preview" : ""}${rangeTapStart === key ? " range-anchor" : ""}`}
                  onPointerDown={(event) => startPointerRange(event, key)}
                  onPointerMove={(event) => movePointerRange(event, key)}
                  onPointerEnter={(event) => movePointerRange(event, key)}
                  onClick={(event) => selectDate(key, event.shiftKey)}
                  title={key > today ? "Future date. Estimated phases remain visible; period records are limited to today or earlier." : fullLabel}
                >
                  <span>{date.getUTCDate()}</span>
                  {isSingleDay ? (
                    <small className="period-sticker">Start · End</small>
                  ) : (
                    <>
                      {isPeriodStart && <small className="period-sticker">Start</small>}
                      {isPeriodEnd && <small className="period-sticker">End</small>}
                    </>
                  )}
                  {record && <i aria-hidden="true" />}
                  {hasLog && <b className="daily-log-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          )}
          <div className="calendar-legend">
            <span className="legend-dot" /> Recorded period{" "}
            {showPrediction && prediction.kind === "estimate" && (
              <>
                <span className="legend-estimated" /> Estimated range{" "}
              </>
            )}
            <span className="legend-today" /> Today
            <span className="legend-log" /> Daily log
          </div>
          <p className="calendar-shortcuts">{view === "month" ? "Drag or Shift+Click for range · ← → navigate days · T today" : "Select a month to open it"}</p>
        </section>

        <section
          className={`period-form-card${rangeFormFocus ? " range-form-focus" : ""}`}
          aria-labelledby="period-form-title"
        >
          <span className="form-icon">
            <CalendarDays size={23} strokeWidth={1.7} />
          </span>
          <h2 id="period-form-title">
            {form.id ? "Edit period" : "Add a period"}
          </h2>
          <p className="form-intro">
            Choose a date on the calendar or enter dates below.
          </p>
          <button type="button" className={`range-mode-pill${rangeMode ? " active" : ""}`} aria-pressed={rangeMode} onClick={() => { setRangeMode((active) => !active); setRangeTapStart(null); setRangePreview(null); }}>
            Select range on calendar{rangeTapStart ? " · choose end date" : ""}
          </button>
          <form onSubmit={submitPeriod} noValidate>
            <div className="form-field">
              <label htmlFor="period-start">
                Start date <span aria-hidden="true">*</span>
              </label>
              <input
                id="period-start"
                type="date"
                required
                max={today}
                value={form.startDate}
                aria-invalid={Boolean(errors.startDate)}
                aria-describedby={
                  errors.startDate ? "period-start-error" : undefined
                }
                onChange={(event) => {
                  const value = event.target.value;
                  setForm({ ...form, startDate: value });
                  setErrors({ ...errors, startDate: value > today ? "Period dates cannot be in the future." : undefined });
                }}
              />
              {errors.startDate && (
                <p className="field-error" id="period-start-error">
                  {errors.startDate}
                </p>
              )}
            </div>
            <div className="form-field">
              <label htmlFor="period-end">
                End date <span className="optional">Optional</span>
              </label>
              <input
                id="period-end"
                type="date"
                max={today}
                value={form.endDate}
                aria-invalid={Boolean(errors.endDate)}
                aria-describedby={
                  errors.endDate ? "period-end-error" : "period-end-help"
                }
                onChange={(event) => {
                  const value = event.target.value;
                  setForm({ ...form, endDate: value });
                  setErrors({ ...errors, endDate: value > today ? "Period dates cannot be in the future." : undefined });
                }}
              />
              {errors.endDate ? (
                <p className="field-error" id="period-end-error">
                  {errors.endDate}
                </p>
              ) : (
                <p className="field-help" id="period-end-help">
                  Leave blank if your period is ongoing.
                </p>
              )}
            </div>
            <button
              className="primary-button form-submit"
              type="submit"
              disabled={saving || loading || hasFuturePeriodDate}
            >
              {saving ? "Saving…" : form.id ? "Save changes" : "Add period"}
            </button>
          </form>
          {form.id && (
            <button
              type="button"
              className="remove-button"
              onClick={removePeriod}
              disabled={saving}
            >
              <Trash2 size={16} aria-hidden="true" /> Remove period
            </button>
          )}
          <p className="form-notice" role="status" aria-live="polite">
            {notice}
          </p>
        </section>
      </div>

      <div className="daily-log-layout">
        <DailyLogForm date={selectedDate} repository={indexedDbDailyLogRepository} />
        <aside className="logged-days-panel" aria-labelledby="logged-days-title">
          <div className="logged-days-heading"><div><p className="calendar-caption">YOUR HISTORY</p><h2 id="logged-days-title">Logged days</h2></div><span>{newestDailyLogs.length}</span></div>
          {newestDailyLogs.length ? <div className="logged-days-list">
            {newestDailyLogs.map((log) => {
              const summary = [
                log.painLevel !== null ? `Pain ${log.painLevel}` : "",
                log.moods.map((mood) => mood[0]!.toUpperCase() + mood.slice(1)).join(", "),
                log.flow && log.flow !== "none" ? log.flow[0]!.toUpperCase() + log.flow.slice(1) : log.flow === "none" ? "No flow" : "",
                log.energy ? `${log.energy[0]!.toUpperCase()}${log.energy.slice(1)} energy` : "",
              ].filter(Boolean).join(" · ") || "Saved log";
              return <button key={log.date} type="button" className={`logged-day-item${selectedDate === log.date ? " active" : ""}`} aria-current={selectedDate === log.date ? "date" : undefined} onClick={() => openLoggedDay(log.date)}>
                <strong>{compactLogDate(log.date)}</strong><span>{summary}</span>
              </button>;
            })}
          </div> : <p className="logged-days-empty">Your saved daily logs will appear here.</p>}
        </aside>
      </div>

      <section className="period-list" aria-labelledby="period-list-title">
        <div className="period-list-heading">
          <h2 id="period-list-title">Periods this month</h2>
          <span>
            {visiblePeriods.length}{" "}
            {visiblePeriods.length === 1 ? "record" : "records"}
          </span>
        </div>
        {loading ? (
          <p className="period-empty">Loading your saved periods…</p>
        ) : visiblePeriods.length ? (
          <div className="period-rows">
            {visiblePeriods.map((record) => (
              <button
                key={record.id}
                type="button"
                className="period-row"
                onClick={() => editPeriod(record)}
              >
                <span className="period-row-icon">
                  <CalendarDays size={18} />
                </span>
                <span>
                  <strong>{displayDate(record.startDate)}</strong>
                  <small>
                    {record.endDate
                      ? `Through ${displayDate(record.endDate)}`
                      : "Ongoing period"}
                  </small>
                </span>
                <span className="period-row-edit">
                  Edit <ChevronRight size={17} aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="period-empty">
            No periods recorded for this month. Select a day to add one.
          </p>
        )}
      </section>
    </div>
  );
}
