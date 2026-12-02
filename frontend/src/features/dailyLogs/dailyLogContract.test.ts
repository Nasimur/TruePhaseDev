import { describe, expect, it } from "vitest";
import {
  DailyLogValidationError,
  previewDailyLogRepository as repo,
} from "./dailyLogContract";

describe("previewDailyLogRepository", () => {
  it("saves, patches, clears and removes a log", async () => {
    const date = "2026-11-03";
    await repo.save({ date, painLevel: 4, moods: ["calm"], notes: "ok" });
    const patched = await repo.save({ date, energy: "high" });
    expect(patched).toMatchObject({
      painLevel: 4,
      moods: ["calm"],
      energy: "high",
    });
    const cleared = await repo.save({ date, painLevel: null, moods: [] });
    expect(cleared).toMatchObject({ painLevel: null, moods: [], notes: "ok" });
    await repo.remove(date);
    expect(await repo.getByDate(date)).toBeUndefined();
  });

  it("throws DailyLogValidationError for bad input", async () => {
    await expect(repo.getByDate("2026-13-40")).rejects.toBeInstanceOf(
      DailyLogValidationError,
    );
    await expect(
      repo.save({ date: "2026-11-04", painLevel: 11 }),
    ).rejects.toMatchObject({ name: "DailyLogValidationError" });
    await expect(repo.remove("nope")).rejects.toMatchObject({
      name: "DailyLogValidationError",
    });
    expect(await repo.getByDate("2026-11-04")).toBeUndefined();
  });
});
