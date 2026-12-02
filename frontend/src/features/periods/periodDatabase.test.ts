import "fake-indexeddb/auto";

import Dexie, { type Table } from "dexie";
import { afterEach, describe, expect, it } from "vitest";

import type { PeriodRecord } from "../../models/types";
import { createIndexedDbDailyLogRepository } from "./dailyLogRepository";
import { PeriodDatabase } from "./periodDatabase";
import {
  createIndexedDbPeriodRepository,
  PeriodValidationError,
} from "./periodRepository";

// A copy of the schema as released on main before daily logs existed. It
// must not import PeriodDatabase, so the test reproduces a real v1 install.
class LegacyV1Database extends Dexie {
  periods!: Table<PeriodRecord, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({ periods: "&id,startDate" });
  }
}

const synthetic: PeriodRecord[] = [
  { id: "legacy-a", startDate: "2026-08-03", endDate: "2026-08-07" },
  { id: "legacy-b", startDate: "2026-08-31", endDate: null },
];

const openDatabases: Dexie[] = [];
const names = new Set<string>();

function track<T extends Dexie>(database: T): T {
  openDatabases.push(database);
  names.add(database.name);
  return database;
}

async function createV1Database(): Promise<string> {
  const name = `TruePhase-migration-${crypto.randomUUID()}`;
  const legacy = track(new LegacyV1Database(name));
  await legacy.periods.bulkAdd(synthetic);
  expect(legacy.verno).toBe(1);
  expect(legacy.tables.map((table) => table.name)).toEqual(["periods"]);
  legacy.close();
  return name;
}

afterEach(async () => {
  for (const database of openDatabases.splice(0)) database.close();
  await Promise.all([...names].map((name) => Dexie.delete(name)));
  names.clear();
});

describe("PeriodDatabase schema", () => {
  it("declares version 1 unchanged and adds dailyLogs in version 2", () => {
    const database = new PeriodDatabase("TruePhase-schema-inspection");
    expect(database.verno).toBe(2);
    expect(database.name).toBe("TruePhase-schema-inspection");
    expect(new PeriodDatabase().name).toBe("TruePhase");
  });
});

describe("PeriodDatabase v1 to v2 migration", () => {
  it("keeps existing periods and adds a usable dailyLogs store", async () => {
    const name = await createV1Database();

    const upgraded = track(new PeriodDatabase(name));
    await upgraded.open();
    expect(upgraded.verno).toBe(2);
    expect(upgraded.tables.map((table) => table.name).sort()).toEqual([
      "dailyLogs",
      "periods",
    ]);

    // Periods survive byte-for-byte, and the startDate index still works.
    expect(await upgraded.periods.toArray()).toEqual(synthetic);
    expect(
      await upgraded.periods.where("startDate").above("2026-08-15").toArray(),
    ).toEqual([synthetic[1]]);

    const logs = createIndexedDbDailyLogRepository(upgraded);
    const log = await logs.save({
      date: "2026-08-04",
      painLevel: 4,
      moods: ["calm"],
      energy: "low",
      flow: "medium",
      notes: "Synthetic entry",
    });
    expect(await logs.getByDate("2026-08-04")).toEqual(log);
    expect(await upgraded.periods.toArray()).toEqual(synthetic);

    // Close and reopen: the upgrade is stored, and nothing is lost.
    upgraded.close();
    const reopened = track(new PeriodDatabase(name));
    expect(await reopened.periods.toArray()).toEqual(synthetic);
    expect(await createIndexedDbDailyLogRepository(reopened).list()).toEqual([
      log,
    ]);
  });

  it("keeps period CRUD and overlap validation working after the upgrade", async () => {
    const name = await createV1Database();
    const upgraded = track(new PeriodDatabase(name));
    const periods = createIndexedDbPeriodRepository(upgraded);

    // legacy-b is ongoing from 2026-08-31, so a period inside August
    // overlapping legacy-a must be rejected, and nothing written.
    await expect(
      periods.save({
        id: "new",
        startDate: "2026-08-06",
        endDate: "2026-08-09",
      }),
    ).rejects.toBeInstanceOf(PeriodValidationError);
    expect(await periods.list()).toEqual(synthetic);

    // Edit a migrated record, add a new one, then remove it.
    const edited = { ...synthetic[0], endDate: "2026-08-08" };
    await periods.save(edited);
    const added = {
      id: "new",
      startDate: "2026-07-01",
      endDate: "2026-07-05",
    };
    await periods.save(added);
    expect(await periods.list()).toEqual([added, edited, synthetic[1]]);

    await periods.remove("new");
    expect(await periods.list()).toEqual([edited, synthetic[1]]);
  });
});
