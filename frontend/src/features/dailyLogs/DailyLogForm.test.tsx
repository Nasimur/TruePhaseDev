// @vitest-environment jsdom
import "fake-indexeddb/auto";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { DailyLog } from "../../models/types";
import {
  createIndexedDbDailyLogRepository,
  DailyLogValidationError,
  type DailyLogRepository,
  type DailyLogUpdate,
} from "../periods/dailyLogRepository";
import { PeriodDatabase } from "../periods/periodDatabase";
import { createIndexedDbPeriodRepository } from "../periods/periodRepository";
import { DailyLogForm } from "./DailyLogForm";

const databases: PeriodDatabase[] = [];

function realRepository() {
  const database = new PeriodDatabase(`TruePhase-ui-${crypto.randomUUID()}`);
  databases.push(database);
  return { database, repository: createIndexedDbDailyLogRepository(database) };
}

afterEach(async () => {
  cleanup();
  for (const database of databases.splice(0)) {
    database.close();
    await database.delete();
  }
});

function log(date: string, patch: Partial<DailyLog> = {}): DailyLog {
  return {
    date,
    painLevel: null,
    moods: [],
    energy: null,
    flow: null,
    notes: null,
    ...patch,
  };
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// A repository whose calls stay pending until the test settles them, so the
// test controls the order in which loads, saves and deletes finish.
function controlledRepository() {
  const loads = new Map<string, Deferred<DailyLog | undefined>>();
  const saves: Array<{ input: DailyLogUpdate; result: Deferred<DailyLog> }> =
    [];
  const removes: Array<{ date: string; result: Deferred<void> }> = [];
  const repository: DailyLogRepository = {
    list: async () => [],
    getByDate: (date) => {
      const pending = deferred<DailyLog | undefined>();
      loads.set(date, pending);
      return pending.promise;
    },
    save: (input) => {
      const result = deferred<DailyLog>();
      saves.push({ input, result });
      return result.promise;
    },
    remove: (date) => {
      const result = deferred<void>();
      removes.push({ date, result });
      return result.promise;
    },
  };
  return { repository, loads, saves, removes };
}

const pain = () => screen.getByLabelText(/Pain level/) as HTMLInputElement;
const notes = () => screen.getByLabelText(/Notes/) as HTMLTextAreaElement;
const status = () => screen.getByRole("status");

describe("DailyLogForm with the IndexedDB repository", () => {
  it("saves a log and shows it again after the form is remounted", async () => {
    const { repository } = realRepository();
    const view = render(
      <DailyLogForm date="2026-12-03" repository={repository} />,
    );
    await waitFor(() => expect(pain().matches(":disabled")).toBe(false));

    fireEvent.change(pain(), { target: { value: "4" } });
    fireEvent.click(screen.getByLabelText("calm"));
    fireEvent.click(screen.getByLabelText("anxious"));
    fireEvent.change(screen.getByLabelText(/Energy/), {
      target: { value: "low" },
    });
    fireEvent.change(screen.getByLabelText(/Flow/), {
      target: { value: "light" },
    });
    fireEvent.change(notes(), { target: { value: "Synthetic note" } });
    fireEvent.click(screen.getByRole("button", { name: "Save daily log" }));
    await waitFor(() =>
      expect(status().textContent).toBe("Daily log saved on this device."),
    );

    view.unmount();
    render(<DailyLogForm date="2026-12-03" repository={repository} />);
    await waitFor(() => expect(pain().value).toBe("4"));
    expect((screen.getByLabelText("calm") as HTMLInputElement).checked).toBe(
      true,
    );
    expect(notes().value).toBe("Synthetic note");
    expect(await repository.getByDate("2026-12-03")).toEqual(
      log("2026-12-03", {
        painLevel: 4,
        moods: ["calm", "anxious"],
        energy: "low",
        flow: "light",
        notes: "Synthetic note",
      }),
    );
  });

  it("clears fields by saving null and an empty mood list", async () => {
    const { repository } = realRepository();
    await repository.save(
      log("2026-12-03", { painLevel: 7, moods: ["sad"], notes: "Old" }),
    );
    render(<DailyLogForm date="2026-12-03" repository={repository} />);
    await waitFor(() => expect(pain().value).toBe("7"));

    fireEvent.click(screen.getByRole("button", { name: "Clear fields" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(status().textContent).toBe("Daily log saved on this device."),
    );
    expect(await repository.getByDate("2026-12-03")).toEqual(log("2026-12-03"));
  });

  it("deletes only the shown day's log and leaves the period on that date", async () => {
    const { database, repository } = realRepository();
    const periods = createIndexedDbPeriodRepository(database);
    const period = {
      id: "p1",
      startDate: "2026-12-01",
      endDate: "2026-12-05",
    };
    await periods.save(period);
    await repository.save(log("2026-12-03", { painLevel: 2 }));
    const otherDay = await repository.save(log("2026-12-04", { painLevel: 5 }));

    render(<DailyLogForm date="2026-12-03" repository={repository} />);
    fireEvent.click(
      await screen.findByRole("button", { name: /Delete daily log/ }),
    );
    await waitFor(() =>
      expect(status().textContent).toBe("Daily log deleted from this device."),
    );

    expect(await repository.list()).toEqual([otherDay]);
    expect(await periods.list()).toEqual([period]);
    expect(screen.queryByRole("button", { name: /Delete daily log/ })).toBe(
      null,
    );
  });

  it("locks the form instead of overwriting a corrupt stored log", async () => {
    const { database, repository } = realRepository();
    await database.dailyLogs.put({
      ...log("2026-12-03"),
      painLevel: 99,
    } as DailyLog);

    render(<DailyLogForm date="2026-12-03" repository={repository} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /can't be read, so editing is locked/,
    );
    expect(pain().matches(":disabled")).toBe(true);
    expect(
      screen.getByRole("button", { name: /Save/ }).matches(":disabled"),
    ).toBe(true);
    expect(await database.dailyLogs.get("2026-12-03")).toMatchObject({
      painLevel: 99,
    });
  });
});

describe("DailyLogForm date switching", () => {
  it("resets the previous date's values and Delete button while the next date loads", async () => {
    const { repository, loads } = controlledRepository();
    const view = render(
      <DailyLogForm date="2026-12-03" repository={repository} />,
    );
    loads.get("2026-12-03")!.resolve(log("2026-12-03", { painLevel: 8 }));
    await screen.findByRole("button", { name: /Delete daily log/ });
    expect(pain().value).toBe("8");

    view.rerender(<DailyLogForm date="2026-12-04" repository={repository} />);
    expect(pain().value).toBe("0");
    expect(screen.getByText("—").className).toBe("pain-value");
    expect(screen.queryByRole("button", { name: /Delete daily log/ })).toBe(
      null,
    );
    expect(status().textContent).toBe("Loading daily log…");

    loads.get("2026-12-04")!.resolve(undefined);
    await waitFor(() => expect(status().textContent).toBe(""));
    expect(screen.getByRole("button", { name: "Save daily log" })).toBeTruthy();
  });

  it("ignores a load that finishes after another date was selected", async () => {
    const { repository, loads } = controlledRepository();
    const view = render(
      <DailyLogForm date="2026-12-03" repository={repository} />,
    );
    view.rerender(<DailyLogForm date="2026-12-04" repository={repository} />);
    loads.get("2026-12-04")!.resolve(log("2026-12-04", { painLevel: 2 }));
    await waitFor(() => expect(pain().value).toBe("2"));

    await act(async () => {
      loads.get("2026-12-03")!.resolve(log("2026-12-03", { painLevel: 9 }));
    });
    expect(pain().value).toBe("2");
  });

  it("ignores a save that finishes after another date was selected", async () => {
    const { repository, loads, saves } = controlledRepository();
    const view = render(
      <DailyLogForm date="2026-12-03" repository={repository} />,
    );
    loads.get("2026-12-03")!.resolve(undefined);
    await waitFor(() => expect(pain().matches(":disabled")).toBe(false));
    fireEvent.change(pain(), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save daily log" }));
    expect(saves).toHaveLength(1);
    expect(saves[0]!.input.date).toBe("2026-12-03");

    view.rerender(<DailyLogForm date="2026-12-04" repository={repository} />);
    loads.get("2026-12-04")!.resolve(undefined);
    await waitFor(() => expect(pain().matches(":disabled")).toBe(false));

    await act(async () => {
      saves[0]!.result.resolve(log("2026-12-03", { painLevel: 6 }));
    });
    expect(pain().value).toBe("0");
    expect(screen.getByText("—").className).toBe("pain-value");
    expect(status().textContent).toBe("");
    expect(screen.queryByRole("button", { name: /Delete daily log/ })).toBe(
      null,
    );
    expect(screen.getByRole("button", { name: "Save daily log" })).toBeTruthy();
  });

  it("ignores a failed delete that finishes after another date was selected", async () => {
    const { repository, loads, removes } = controlledRepository();
    const view = render(
      <DailyLogForm date="2026-12-03" repository={repository} />,
    );
    loads.get("2026-12-03")!.resolve(log("2026-12-03", { painLevel: 1 }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Delete daily log/ }),
    );
    expect(removes[0]!.date).toBe("2026-12-03");

    view.rerender(<DailyLogForm date="2026-12-04" repository={repository} />);
    loads.get("2026-12-04")!.resolve(undefined);
    await waitFor(() => expect(pain().matches(":disabled")).toBe(false));

    await act(async () => {
      removes[0]!.result.reject(new Error("disk full"));
    });
    expect(screen.queryByRole("alert")).toBe(null);
    expect(pain().matches(":disabled")).toBe(false);
  });

  it("shows the field rules when the repository rejects the input", async () => {
    const { repository, loads, saves } = controlledRepository();
    render(<DailyLogForm date="2026-12-03" repository={repository} />);
    loads.get("2026-12-03")!.resolve(undefined);
    await waitFor(() => expect(pain().matches(":disabled")).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "Save daily log" }));
    saves[0]!.result.reject(
      new DailyLogValidationError("Check the daily log format."),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Pain must be a whole number from 0 to 10/,
    );
    expect(pain().matches(":disabled")).toBe(false);
  });
});
