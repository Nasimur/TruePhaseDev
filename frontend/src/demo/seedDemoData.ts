import {
  periodDatabase,
  type PeriodDatabase,
} from "../features/periods/periodDatabase";
import { isValidDailyLog, isValidPeriodRecord } from "../models/validation";
import fixture from "./demoData.json";

/**
 * Synthetic data only. Never silently mix sample records with personal records.
 * All writes happen atomically to the two existing IndexedDB stores.
 */
export async function loadPresentationDemoData(
  database: PeriodDatabase = periodDatabase,
): Promise<{ periods: number; dailyLogs: number }> {
  const periods: unknown[] = fixture.periods;
  const dailyLogs: unknown[] = fixture.dailyLogs;
  if (
    !periods.every(isValidPeriodRecord) ||
    !dailyLogs.every(isValidDailyLog)
  ) {
    throw new Error("The bundled demo dataset failed validation.");
  }
  const uniquePeriodIds = new Set(periods.map((record) => record.id));
  const uniqueDates = new Set(dailyLogs.map((record) => record.date));
  if (
    uniquePeriodIds.size !== periods.length ||
    uniqueDates.size !== dailyLogs.length
  ) {
    throw new Error("The demo dataset contains duplicate record identifiers.");
  }

  await database.transaction(
    "rw",
    database.periods,
    database.dailyLogs,
    async () => {
      const [periodCount, dailyLogCount] = await Promise.all([
        database.periods.count(),
        database.dailyLogs.count(),
      ]);
      if (periodCount > 0 || dailyLogCount > 0) {
        throw new Error(
          "This browser already has records. Use a fresh browser profile for the presentation; nothing was changed.",
        );
      }
      await database.periods.bulkAdd(periods);
      await database.dailyLogs.bulkAdd(dailyLogs);
    },
  );
  return { periods: periods.length, dailyLogs: dailyLogs.length };
}
