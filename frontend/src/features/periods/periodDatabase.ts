import Dexie, { type Table } from "dexie";

import type { DailyLog, PeriodRecord } from "../../models/types";

export class PeriodDatabase extends Dexie {
  periods!: Table<PeriodRecord, string>;
  dailyLogs!: Table<DailyLog, string>;

  constructor(name = "TruePhase") {
    super(name);

    // The released schema. Never edit it: existing installs are already at
    // version 1, so changes here would not reach them.
    this.version(1).stores({
      periods: "&id,startDate",
    });

    // Version 2 only adds the date-keyed daily log store. Periods carry over
    // unchanged, so no .upgrade() transformation is needed.
    this.version(2).stores({
      periods: "&id,startDate",
      dailyLogs: "&date",
    });
  }
}

export const periodDatabase = new PeriodDatabase();
