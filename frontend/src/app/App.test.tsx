// @vitest-environment jsdom
import "fake-indexeddb/auto";

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "./App";

afterEach(cleanup);

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const demoButton = () =>
  screen.queryByRole("button", { name: "Load synthetic demo data" });

describe("presentation demo route", () => {
  it("is not shown or linked on the overview", () => {
    renderAt("/");
    expect(demoButton()).toBe(null);
    expect(document.querySelector('a[href="/demo"]')).toBe(null);
  });

  it("is available at /demo", () => {
    renderAt("/demo");
    expect(demoButton()).not.toBe(null);
    expect(document.querySelector('a[href="/demo"]')).toBe(null);
  });
});
