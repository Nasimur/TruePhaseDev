import Dexie, { type Table } from "dexie";

import type { DailyLog, PeriodRecord } from "../../models/types";

export class PeriodDatabase extends Dexie {
  periods!: Table<PeriodRecord, string>;
  dailyLogs!: Table<DailyLog, string>;

  constructor(name = "TruePhase") {
    super(name);
    this.version(1).stores({
      periods: "&id,startDate",
      dailyLogs: "&date",
    });
  }
}

export const periodDatabase = new PeriodDatabase();