import { useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import type { DailyLog, Energy, Flow, Mood } from "../../models/types";
import { isValidDailyLog } from "../../models/validation";
import { displayDate } from "../periods/dateUtils";
import type { DailyLogRepository } from "../periods/dailyLogRepository";

const moods: Mood[] = [
  "happy",
  "sad",
  "neutral",
  "calm",
  "anxious",
  "irritable",
];
const energies: Energy[] = ["low", "medium", "high"];
const flows: Flow[] = ["none", "spotting", "light", "medium", "heavy"];

const validationMessage =
  "Pain must be a whole number from 0 to 10, and notes must be 500 characters or fewer.";
const corruptMessage =
  "This day's saved log can't be read, so editing is locked to avoid overwriting it. Reload the app; if this keeps happening, report it.";

function errorName(error: unknown): string | undefined {
  return error instanceof Error ? error.name : undefined;
}

function emptyLog(date: string): DailyLog {
  return {
    date,
    painLevel: null,
    moods: [],
    energy: null,
    flow: null,
    notes: null,
  };
}

export function DailyLogForm({
  date,
  repository,
}: {
  date: string;
  repository: DailyLogRepository;
}) {
  const [log, setLog] = useState<DailyLog>(() => emptyLog(date));
  const [exists, setExists] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  // Tracks the date currently shown, so a save or delete that finishes after
  // the user picks another date doesn't write its result into the new form.
  const currentDate = useRef(date);
  currentDate.current = date;

  useEffect(() => {
    let active = true;
    // Reset everything tied to the previous date before loading this one, so
    // its values, Delete button or errors never show against the new date.
    setSaving(false);
    setExists(false);
    setLoading(true);
    setNotice("");
    setError("");
    setLoadFailed(false);
    setLog(emptyLog(date));
    repository
      .getByDate(date)
      .then((saved) => {
        if (!active) return;
        setLog(saved ?? emptyLog(date));
        setExists(Boolean(saved));
      })
      .catch((loadError: unknown) => {
        if (active) {
          setLoadFailed(true);
          setError(
            errorName(loadError) === "InvalidStoredDailyLogError"
              ? corruptMessage
              : "Unable to load this day's log. Try again after reloading.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [date, repository]);

  function update(patch: Partial<DailyLog>) {
    setLog((current) => ({ ...current, ...patch }));
    setError("");
    setNotice("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isValidDailyLog(log)) {
      setError(validationMessage);
      return;
    }
    const target = date;
    setSaving(true);
    setError("");
    try {
      // Send all fields so clearing a value writes null or [] rather than
      // accidentally preserving it through the repository's patch behavior.
      const saved = await repository.save({ ...log, moods: [...log.moods] });
      window.dispatchEvent(new Event("truephase-daily-log-changed"));
      if (currentDate.current !== target) return;
      setLog(saved);
      setExists(true);
      setNotice("Daily log saved on this device.");
    } catch (saveError) {
      if (currentDate.current !== target) return;
      showWriteError(
        saveError,
        "Unable to save this daily log. Please try again.",
      );
    } finally {
      if (currentDate.current === target) setSaving(false);
    }
  }

  function showWriteError(writeError: unknown, fallback: string) {
    const name = errorName(writeError);
    if (name === "InvalidStoredDailyLogError") {
      setLoadFailed(true);
      setError(corruptMessage);
    } else if (name === "DailyLogValidationError") {
      setError(validationMessage);
    } else {
      setError(fallback);
    }
  }

  async function remove() {
    const target = date;
    setSaving(true);
    setError("");
    try {
      await repository.remove(target);
      window.dispatchEvent(new Event("truephase-daily-log-changed"));
      if (currentDate.current !== target) return;
      setLog(emptyLog(target));
      setExists(false);
      setNotice("Daily log deleted from this device.");
    } catch (removeError) {
      if (currentDate.current !== target) return;
      showWriteError(
        removeError,
        "Unable to remove this daily log. Please try again.",
      );
    } finally {
      if (currentDate.current === target) setSaving(false);
    }
  }

  return (
    <section className="daily-log-card" aria-labelledby="daily-log-title">
      <h2 id="daily-log-title">Daily log · {displayDate(date)}</h2>
      <p className="form-intro">
        Select a calendar date to create or reopen its log. Period dates are
        managed separately.
      </p>
      <p className="storage-note" role="note">
        Saved only in this browser on this device. It isn't backed up, and
        clearing site data deletes it.
      </p>
      <form onSubmit={save} noValidate aria-busy={loading || saving}>
        <fieldset disabled={loading || saving || loadFailed}>
          <div className="form-field">
            <label htmlFor="log-pain">
              Pain level <span className="optional">Optional · 0–10</span>
            </label>
            <input
              id="log-pain"
              type="number"
              min="0"
              max="10"
              step="1"
              inputMode="numeric"
              value={log.painLevel ?? ""}
              aria-invalid={Boolean(error && !isValidDailyLog(log))}
              onChange={(event) =>
                update({
                  painLevel:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                })
              }
            />
          </div>
          <fieldset className="log-options">
            <legend>
              Moods <span className="optional">Choose any</span>
            </legend>
            <div className="log-option-grid">
              {moods.map((mood) => (
                <label key={mood}>
                  <input
                    type="checkbox"
                    checked={log.moods.includes(mood)}
                    onChange={(event) =>
                      update({
                        moods: event.target.checked
                          ? [...log.moods, mood]
                          : log.moods.filter((value) => value !== mood),
                      })
                    }
                  />
                  {mood}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-field">
            <label htmlFor="log-energy">
              Energy <span className="optional">Optional</span>
            </label>
            <select
              id="log-energy"
              value={log.energy ?? ""}
              onChange={(event) =>
                update({
                  energy: (event.target.value || null) as Energy | null,
                })
              }
            >
              <option value="">Not recorded</option>
              {energies.map((energy) => (
                <option key={energy} value={energy}>
                  {energy}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="log-flow">
              Flow <span className="optional">Optional</span>
            </label>
            <select
              id="log-flow"
              value={log.flow ?? ""}
              onChange={(event) =>
                update({ flow: (event.target.value || null) as Flow | null })
              }
            >
              <option value="">Not recorded</option>
              {flows.map((flow) => (
                <option key={flow} value={flow}>
                  {flow}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="log-notes">
              Notes <span className="optional">Optional</span>
            </label>
            <textarea
              id="log-notes"
              rows={4}
              value={log.notes ?? ""}
              aria-describedby="log-notes-count"
              onChange={(event) =>
                update({ notes: event.target.value || null })
              }
            />
            <p className="field-help" id="log-notes-count">
              {log.notes?.length ?? 0}/500 characters
            </p>
          </div>
        </fieldset>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="log-actions">
          <button
            className="primary-button"
            type="submit"
            disabled={loading || saving || loadFailed}
          >
            {saving ? "Saving…" : exists ? "Save changes" : "Save daily log"}
          </button>
          <button
            className="clear-button"
            type="button"
            disabled={loading || saving || loadFailed}
            onClick={() => {
              setLog(emptyLog(date));
              setError("");
              setNotice("Fields cleared. Save to update this log.");
            }}
          >
            Clear fields
          </button>
          {exists && !loading && (
            <button
              className="remove-button"
              type="button"
              disabled={loading || saving || loadFailed}
              onClick={remove}
            >
              <Trash2 size={16} aria-hidden="true" /> Delete daily log
            </button>
          )}
        </div>
      </form>
      <p className="form-notice" role="status" aria-live="polite">
        {loading ? "Loading daily log…" : notice}
      </p>
    </section>
  );
}
