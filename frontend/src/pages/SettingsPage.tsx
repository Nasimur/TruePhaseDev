import { useState } from "react";
import { Download, Moon, Sun } from "lucide-react";
import { indexedDbDailyLogRepository } from "../features/periods/dailyLogRepository";
import { indexedDbPeriodRepository } from "../features/periods/periodRepository";
import {
  readSetting,
  readTheme,
  SHOW_CALENDAR_PREDICTION,
  SHOW_INSIGHTS_PREDICTION,
  writeSetting,
  writeTheme,
  type ThemePreference,
} from "../features/settings/settings";

export function SettingsPage() {
  const [theme, setTheme] = useState<ThemePreference>(readTheme);
  const [calendarPrediction, setCalendarPrediction] = useState(() =>
    readSetting(SHOW_CALENDAR_PREDICTION, true),
  );
  const [insightsPrediction, setInsightsPrediction] = useState(() =>
    readSetting(SHOW_INSIGHTS_PREDICTION, true),
  );
  const [notice, setNotice] = useState("");

  function chooseTheme(value: ThemePreference) {
    setTheme(value);
    writeTheme(value);
  }

  function toggleSetting(
    key: string,
    value: boolean,
    update: (next: boolean) => void,
  ) {
    update(value);
    writeSetting(key, value);
  }

  async function exportData() {
    const [periods, dailyLogs] = await Promise.all([
      indexedDbPeriodRepository.list(),
      indexedDbDailyLogRepository.list(),
    ]);
    const payload = {
      exportedAt: new Date().toISOString(),
      periods,
      dailyLogs,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `truephase-export-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice("Your data export was downloaded.");
  }

  return (
    <div className="page settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">YOUR PREFERENCES</p>
          <h1>Settings</h1>
          <p className="page-subtitle">Make TruePhase feel right for you.</p>
        </div>
      </div>

      <section className="settings-card" aria-labelledby="theme-title">
        <p className="settings-kicker">APPEARANCE</p>
        <h2 id="theme-title">Theme</h2>
        <p>Choose how TruePhase looks on this device.</p>
        <div className="theme-options" role="group" aria-label="Theme preference">
          <button className={theme === "light" ? "selected" : ""} onClick={() => chooseTheme("light")} type="button"><Sun size={18} /> Light mode</button>
          <button className={theme === "dark" ? "selected" : ""} onClick={() => chooseTheme("dark")} type="button"><Moon size={18} /> Dark mode</button>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="prediction-settings-title">
        <p className="settings-kicker">PREDICTIONS</p>
        <h2 id="prediction-settings-title">Prediction visibility</h2>
        <p>Control where estimates appear. Your underlying records are unchanged.</p>
        <label className="settings-toggle"><span>Show prediction on Calendar</span><input type="checkbox" checked={calendarPrediction} onChange={(e) => toggleSetting(SHOW_CALENDAR_PREDICTION, e.target.checked, setCalendarPrediction)} /></label>
        <label className="settings-toggle"><span>Show predictions on Insights</span><input type="checkbox" checked={insightsPrediction} onChange={(e) => toggleSetting(SHOW_INSIGHTS_PREDICTION, e.target.checked, setInsightsPrediction)} /></label>
      </section>

      <section className="settings-card" aria-labelledby="data-title">
        <p className="settings-kicker">YOUR DATA</p>
        <h2 id="data-title">Export records</h2>
        <p>Download your period records and daily logs as a JSON file.</p>
        <button className="primary-button" type="button" onClick={exportData}><Download size={17} /> Export my data</button>
        <p className="form-notice" role="status">{notice}</p>
      </section>
    </div>
  );
}
