import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { PeriodDatabase } from "../features/periods/periodDatabase";
import { loadPresentationDemoData } from "./seedDemoData";
import fixture from "./demoData.json";
import type { PeriodRecord } from "../models/types";
import { isValidDailyLog, isValidPeriodRecord } from "../models/validation";
import { predictNextPeriod } from "../features/predictions/predictNextPeriod";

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
    expect(loaded.periods).toBe(14);
    expect(loaded.dailyLogs).toBe(67);
    expect(await db.periods.count()).toBe(14);
    expect(await db.dailyLogs.count()).toBe(67);
    await expect(loadPresentationDemoData(db)).rejects.toThrow(
      /already has records/,
    );
    expect(await db.periods.count()).toBe(14);
    expect(await db.dailyLogs.count()).toBe(67);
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

describe("presentation demo dataset", () => {
  it("is valid, uses the synthetic periods and has no logs after December 6, 2026", () => {
    expect(fixture.source.periods).toMatch(/syn-regular-050/);
    expect(fixture.periods.every(isValidPeriodRecord)).toBe(true);
    expect(fixture.dailyLogs.every(isValidDailyLog)).toBe(true);
    expect(fixture.dailyLogs.every((log) => log.date <= "2026-12-06")).toBe(
      true,
    );
  });

  it("still gives an estimate, not an overdue one, through the showcase", () => {
    for (const today of ["2026-12-08", "2026-12-14", "2026-12-20"]) {
      const prediction = predictNextPeriod(
        fixture.periods as PeriodRecord[],
        today,
      );
      expect(prediction).toMatchObject({
        kind: "estimate",
        nextStartDate: "2026-12-28",
        overdue: false,
        confidence: { level: "high" },
      });
    }
  });
});
