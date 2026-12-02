import type { DailyLog } from "../../models/types";
import { isValidDailyLog, isValidDate } from "../../models/validation";

// Matches the repository API currently proposed on issue-12. Replace this
// preview adapter with Annifa's IndexedDB repository after the v2 migration.
export type DailyLogUpdate = Partial<Omit<DailyLog, "date">> & { date: string };

export interface DailyLogRepository {
  list(): Promise<DailyLog[]>;
  getByDate(date: string): Promise<DailyLog | undefined>;
  save(input: DailyLogUpdate): Promise<DailyLog>;
  remove(date: string): Promise<void>;
}

// Names and messages match issue-12's dailyLogRepository.ts. The form checks
// errors by `name`, so it works with either implementation's classes.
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

const previewLogs = new Map<string, DailyLog>();

export const previewDailyLogRepository: DailyLogRepository = {
  async list() {
    return [...previewLogs.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
  },
  async getByDate(date) {
    if (!isValidDate(date))
      throw new DailyLogValidationError("Check the daily log format.");
    return previewLogs.get(date);
  },
  async save(input) {
    if (!input || typeof input !== "object" || !isValidDate(input.date)) {
      throw new DailyLogValidationError("Check the daily log format.");
    }
    const previous = previewLogs.get(input.date);
    const value: DailyLog = {
      date: input.date,
      painLevel:
        input.painLevel !== undefined
          ? input.painLevel
          : (previous?.painLevel ?? null),
      moods: [...(input.moods ?? previous?.moods ?? [])],
      energy:
        input.energy !== undefined ? input.energy : (previous?.energy ?? null),
      flow: input.flow !== undefined ? input.flow : (previous?.flow ?? null),
      notes:
        input.notes !== undefined ? input.notes : (previous?.notes ?? null),
    };
    if (!isValidDailyLog(value)) {
      throw new DailyLogValidationError("Check the daily log format.");
    }
    previewLogs.set(value.date, value);
    return value;
  },
  async remove(date) {
    if (!isValidDate(date))
      throw new DailyLogValidationError("Check the daily log format.");
    previewLogs.delete(date);
  },
};
