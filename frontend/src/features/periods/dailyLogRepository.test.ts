import "fake-indexeddb/auto";

import { afterEach, describe, expect, it } from "vitest";

import type { DailyLog } from "../../models/types";
import { PeriodDatabase } from "./periodDatabase";
import { createIndexedDbPeriodRepository } from "./periodRepository";
import {
  createIndexedDbDailyLogRepository,
  DailyLogValidationError,
  InvalidStoredDailyLogError,
} from "./dailyLogRepository";

const databases: PeriodDatabase[] = [];

function createRepository() {
  const name = `TruePhase-test-${crypto.randomUUID()}`;
  const database = new PeriodDatabase(name);
  databases.push(database);
  return { database, repository: createIndexedDbDailyLogRepository(database) };
}

afterEach(async () => {
  const openDatabases = databases.splice(0);
  const names = new Set(openDatabases.map((database) => database.name));
  for (const database of openDatabases) database.close();
  await Promise.all(
    [...names].map(async (name) => {
      const database = new PeriodDatabase(name);
      await database.delete();
    }),
  );
});

describe("IndexedDB daily log repository", () => {
  it("persists daily logs across database connections and lists them by date", async () => {
    const { database, repository } = createRepository();
    const later = await repository.save({
      date: "2026-10-20",
      painLevel: 2,
      moods: ["calm"],
      energy: "high",
      flow: "none",
      notes: "Felt great",
    });
    const earlier = await repository.save({
      date: "2026-10-12",
      painLevel: 6,
      moods: ["anxious", "irritable"],
      energy: "low",
      flow: "heavy",
      notes: "First day cramps",
    });

    database.close();

    const reopened = new PeriodDatabase(database.name);
    databases.push(reopened);
    const persistedRepository = createIndexedDbDailyLogRepository(reopened);
    expect(await persistedRepository.list()).toEqual([earlier, later]);
    expect(await persistedRepository.getByDate("2026-10-12")).toEqual(earlier);
    expect(await persistedRepository.getByDate("2026-10-15")).toBeUndefined();
  });

  it("rejects invalid daily logs without writing them", async () => {
    const { repository } = createRepository();

    await expect(
      repository.save({
        date: "2026-02-30",
        painLevel: 3,
      }),
    ).rejects.toBeInstanceOf(DailyLogValidationError);

    await expect(
      repository.save({
        date: "2026-10-12",
        painLevel: 15,
      }),
    ).rejects.toBeInstanceOf(DailyLogValidationError);

    expect(await repository.list()).toEqual([]);
  });

  it("preserves existing fields on partial edits without creating duplicates", async () => {
    const { database, repository } = createRepository();

    await repository.save({
      date: "2026-10-12",
      painLevel: 5,
      moods: ["calm"],
      energy: "medium",
      flow: "light",
      notes: "Morning entry",
    });

    const updated = await repository.save({
      date: "2026-10-12",
      painLevel: undefined,
      notes: "Updated evening note",
    });

    expect(updated).toEqual({
      date: "2026-10-12",
      painLevel: 5,
      moods: ["calm"],
      energy: "medium",
      flow: "light",
      notes: "Updated evening note",
    });
    expect(await database.dailyLogs.count()).toBe(1);
    expect(await repository.list()).toEqual([updated]);
  });

  it("clears scalar fields with null and moods with an empty array", async () => {
    const { repository } = createRepository();
    await repository.save({
      date: "2026-10-12",
      painLevel: 5,
      moods: ["calm", "happy"],
      energy: "medium",
      flow: "light",
      notes: "Morning entry",
    });

    const cleared = await repository.save({
      date: "2026-10-12",
      painLevel: null,
      moods: [],
      energy: null,
      flow: null,
      notes: null,
    });

    expect(cleared).toEqual({
      date: "2026-10-12",
      painLevel: null,
      moods: [],
      energy: null,
      flow: null,
      notes: null,
    });
    expect(await repository.getByDate("2026-10-12")).toEqual(cleared);
  });

  it("rejects invalid edits without changing the existing log", async () => {
    const { repository } = createRepository();
    const original = await repository.save({
      date: "2026-10-12",
      painLevel: 3,
      moods: ["calm"],
    });

    await expect(
      repository.save({
        date: "2026-10-12",
        moods: ["ecstatic" as DailyLog["moods"][number]],
      }),
    ).rejects.toBeInstanceOf(DailyLogValidationError);
    await expect(
      repository.save({ date: "2026-10-12", moods: ["calm", "calm"] }),
    ).rejects.toBeInstanceOf(DailyLogValidationError);
    await expect(
      repository.save({ date: "2026-10-12", painLevel: 2.5 }),
    ).rejects.toBeInstanceOf(DailyLogValidationError);
    await expect(repository.getByDate("2026-13-01")).rejects.toBeInstanceOf(
      DailyLogValidationError,
    );

    expect(await repository.list()).toEqual([original]);
  });

  it("leaves a period on the same date unchanged when saving or removing a log", async () => {
    const { database, repository } = createRepository();
    const periods = createIndexedDbPeriodRepository(database);
    const period = {
      id: "period-1",
      startDate: "2026-10-10",
      endDate: "2026-10-14",
    };
    await periods.save(period);

    await repository.save({ date: "2026-10-12", flow: "heavy" });
    expect(await periods.list()).toEqual([period]);

    await repository.remove("2026-10-12");
    expect(await periods.list()).toEqual([period]);
    expect(await repository.list()).toEqual([]);
  });

  it("merges concurrent partial edits atomically", async () => {
    const { repository } = createRepository();

    await Promise.all([
      repository.save({
        date: "2026-10-12",
        painLevel: 4,
        moods: ["happy"],
      }),
      repository.save({
        date: "2026-10-12",
        energy: "high",
        notes: "Concurrent update",
      }),
    ]);

    expect(await repository.getByDate("2026-10-12")).toEqual({
      date: "2026-10-12",
      painLevel: 4,
      moods: ["happy"],
      energy: "high",
      flow: null,
      notes: "Concurrent update",
    });
  });

  it("fails closed when stored daily log data is invalid", async () => {
    const { database, repository } = createRepository();
    await database.dailyLogs.put({
      date: "2026-10-12",
      painLevel: 99,
      moods: [],
      energy: null,
      flow: null,
      notes: null,
    } as DailyLog);

    await expect(repository.list()).rejects.toBeInstanceOf(
      InvalidStoredDailyLogError,
    );
    await expect(repository.getByDate("2026-10-12")).rejects.toBeInstanceOf(
      InvalidStoredDailyLogError,
    );
    await expect(
      repository.save({
        date: "2026-10-12",
        notes: "Should not overwrite",
      }),
    ).rejects.toBeInstanceOf(InvalidStoredDailyLogError);
    expect(await database.dailyLogs.count()).toBe(1);
  });

  it("rejects notes over 500 characters and keeps exactly 500", async () => {
    const { repository } = createRepository();

    await expect(
      repository.save({ date: "2026-10-12", notes: "x".repeat(501) }),
    ).rejects.toBeInstanceOf(DailyLogValidationError);
    expect(await repository.list()).toEqual([]);

    const saved = await repository.save({
      date: "2026-10-12",
      notes: "x".repeat(500),
    });
    expect(saved.notes).toHaveLength(500);
  });

  it("keeps cleared values after the database is reopened", async () => {
    const { database, repository } = createRepository();
    await repository.save({
      date: "2026-10-12",
      painLevel: 6,
      moods: ["sad"],
      energy: "low",
      flow: "heavy",
      notes: "Before",
    });
    await repository.save({
      date: "2026-10-12",
      painLevel: null,
      moods: [],
      energy: "medium",
      flow: null,
      notes: null,
    });
    database.close();

    const reopened = new PeriodDatabase(database.name);
    databases.push(reopened);
    expect(
      await createIndexedDbDailyLogRepository(reopened).getByDate("2026-10-12"),
    ).toEqual({
      date: "2026-10-12",
      painLevel: null,
      moods: [],
      energy: "medium",
      flow: null,
      notes: null,
    });
    expect(await reopened.dailyLogs.count()).toBe(1);
  });

  it("deletes only the selected day's log", async () => {
    const { repository } = createRepository();
    const before = await repository.save({ date: "2026-10-11", painLevel: 1 });
    await repository.save({ date: "2026-10-12", painLevel: 2 });
    const after = await repository.save({ date: "2026-10-13", painLevel: 3 });

    await repository.remove("2026-10-12");

    expect(await repository.list()).toEqual([before, after]);
  });

  it("removes a daily log by date", async () => {
    const { repository } = createRepository();
    await repository.save({
      date: "2026-10-12",
      painLevel: 3,
      notes: "To delete",
    });

    await repository.remove("2026-10-12");

    expect(await repository.getByDate("2026-10-12")).toBeUndefined();
    expect(await repository.list()).toEqual([]);
  });
});

it("defaults omitted fields to null and preserves empty mood arrays", async () => {
    const { repository } = createRepository();

    const minimal = await repository.save({
      date: "2026-10-12",
    });

    expect(minimal).toEqual({
      date: "2026-10-12",
      painLevel: null,
      moods: [],
      energy: null,
      flow: null,
      notes: null,
    });

    const clearedMoods = await repository.save({
      date: "2026-10-12",
      moods: [],
      painLevel: 2,
    });

    expect(clearedMoods.moods).toEqual([]);
    expect(clearedMoods.painLevel).toBe(2);
    expect(await repository.getByDate("2026-10-12")).toEqual(clearedMoods);
  });