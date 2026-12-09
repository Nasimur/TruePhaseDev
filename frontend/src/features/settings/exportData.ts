import type { DailyLog, PeriodRecord } from "../../models/types";
import {
  indexedDbDailyLogRepository,
  type DailyLogRepository,
} from "../periods/dailyLogRepository";
import {
  indexedDbPeriodRepository,
  type PeriodRepository,
} from "../periods/periodRepository";

export type ExportFile = {
  app: "TruePhase";
  version: 1;
  exportedAt: string;
  periods: PeriodRecord[];
  dailyLogs: DailyLog[];
};

export async function buildExport(
  periodRepository: PeriodRepository = indexedDbPeriodRepository,
  dailyLogRepository: DailyLogRepository = indexedDbDailyLogRepository,
  now: Date = new Date(),
): Promise<ExportFile> {
  const [periods, dailyLogs] = await Promise.all([
    periodRepository.list(),
    dailyLogRepository.list(),
  ]);
  return {
    app: "TruePhase",
    version: 1,
    exportedAt: now.toISOString(),
    periods,
    dailyLogs,
  };
}

/** Saves a JSON file through a temporary link. Works in Chromium, Firefox and Safari. */
export function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.hidden = true;
  // Firefox needs the link in the document, and Safari can cancel the
  // download if the URL is revoked in the same task as the click.
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
