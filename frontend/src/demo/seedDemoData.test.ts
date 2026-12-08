import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { PeriodDatabase } from "../features/periods/periodDatabase";
import { loadPresentationDemoData } from "./seedDemoData";

const databases: PeriodDatabase[] = [];
function isolatedDb() {
  const db = new PeriodDatabase(
    `TruePhase-presentation-${crypto.randomUUID()}`,
  );
  databases.push(db);
  return db;
}
afterEach(async () => {
  for (const db of databases.splice(0)) {
    db.close();
    await db.delete();
  }
});

describe("presentation demo seeding", () => {
  it("loads demo records and blocks a second load without changing existing data", async () => {
    const db = isolatedDb();
    const loaded = await loadPresentationDemoData(db);
    expect(loaded.periods).toBe(10);
    expect(loaded.dailyLogs).toBe(56);
    expect(await db.periods.count()).toBe(10);
    expect(await db.dailyLogs.count()).toBe(56);
    await expect(loadPresentationDemoData(db)).rejects.toThrow(
      /already has records/,
    );
    expect(await db.periods.count()).toBe(10);
    expect(await db.dailyLogs.count()).toBe(56);
  });

  it("refuses to seed even if only daily log records already exist", async () => {
    const db = isolatedDb();
    await db.dailyLogs.put({
      date: "2026-01-01",
      painLevel: null,
      moods: [],
      energy: null,
      flow: null,
      notes: null,
    });
    await expect(loadPresentationDemoData(db)).rejects.toThrow(
      /already has records/,
    );
    expect(await db.periods.count()).toBe(0);
    expect(await db.dailyLogs.count()).toBe(1);
  });
});
