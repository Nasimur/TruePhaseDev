import type { DailyLog } from "../../models/types";
import { isValidDailyLog, isValidDate } from "../../models/validation";
import { periodDatabase, type PeriodDatabase } from "./periodDatabase";

export type DailyLogUpdate = Partial<Omit<DailyLog, "date">> & { date: string };

export interface DailyLogRepository {
  list(): Promise<DailyLog[]>;
  getByDate(date: string): Promise<DailyLog | undefined>;
  save(input: DailyLogUpdate): Promise<DailyLog>;
  remove(date: string): Promise<void>;
}

export class DailyLogValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DailyLogValidationError";
  }
}

export class InvalidStoredDailyLogError extends Error {
  constructor() {
    super(
      "Invalid daily log found in storage. This may indicate a bug in the application or a corrupted database.",
    );
    this.name = "InvalidStoredDailyLogError";
  }
}

function assertValidStoredDailyLogs(
  values: unknown[],
): asserts values is DailyLog[] {
  if (!values.every(isValidDailyLog)) {
    throw new InvalidStoredDailyLogError();
  }
}

function createEmptyDailyLog(date: string): DailyLog {
  return {
    date,
    painLevel: null,
    moods: [],
    energy: null,
    flow: null,
    notes: null,
  };
}

export function createIndexedDbDailyLogRepository(
  database: PeriodDatabase = periodDatabase,
): DailyLogRepository {
  return {
    async list() {
      const records: unknown[] = await database.dailyLogs.toArray();
      assertValidStoredDailyLogs(records);
      return records.sort((left, right) => left.date.localeCompare(right.date));
    },
    async getByDate(date) {
      if (!isValidDate(date)) {
        throw new DailyLogValidationError("Check the daily log format.");
      }
      const existing: unknown = await database.dailyLogs.get(date);
      if (existing === undefined) {
        return undefined;
      }
      if (!isValidDailyLog(existing)) {
        throw new InvalidStoredDailyLogError();
      }
      return existing;
    },
    async save(input) {
      if (!input || typeof input !== "object" || !isValidDate(input.date)) {
        throw new DailyLogValidationError("Check the daily log format.");
      }
      return database.transaction("rw", database.dailyLogs, async () => {
        const existing: unknown = await database.dailyLogs.get(input.date);
        if (existing !== undefined && !isValidDailyLog(existing)) {
          throw new InvalidStoredDailyLogError();
        }
        const base = existing ?? createEmptyDailyLog(input.date);
        const merged: DailyLog = {
          date: input.date,
          painLevel:
            input.painLevel !== undefined ? input.painLevel : base.painLevel,
          moods:
            input.moods !== undefined ? [...input.moods] : [...base.moods],
          energy: input.energy !== undefined ? input.energy : base.energy,
          flow: input.flow !== undefined ? input.flow : base.flow,
          notes: input.notes !== undefined ? input.notes : base.notes,
        };
        if (!isValidDailyLog(merged)) {
          throw new DailyLogValidationError("Check the daily log format.");
        }
        await database.dailyLogs.put(merged);
        return merged;
      });
    },
    async remove(date) {
      if (!isValidDate(date)) {
        throw new DailyLogValidationError("Check the daily log format.");
      }
      await database.dailyLogs.delete(date);
    },
  };
}

export const indexedDbDailyLogRepository =
  createIndexedDbDailyLogRepository();