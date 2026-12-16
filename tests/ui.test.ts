// @vitest-environment jsdom

import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PriceSearch from "../app/components/PriceSearch";
import { AlertSettingsForm } from "../app/components/AccountControls";


vi.mock("next/link", () => ({
  default: function MockLink({ href, children, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) {
    const { prefetch: _prefetch, ...anchorProps } = props;
    return createElement("a", { href, ...anchorProps }, children);
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const milkHits = [{ id: 1, name: "UHT milk 6x1L", price: "S$12.43" }];

function suggestionResponse(hits = milkHits) {
  return { ok: true, json: async () => ({ hits, total: hits.length }) };
}

async function finishDebounce() {
  await act(async () => {
    vi.advanceTimersByTime(180);
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("product suggestions", () => {
  it("does not show products from the previous query while a new search is pending", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(suggestionResponse()));
    render(createElement(PriceSearch));
    const input = screen.getByLabelText("Find a product");

    fireEvent.change(input, { target: { value: "milk" } });
    await finishDebounce();
    expect(screen.getByText("UHT milk 6x1L")).toBeTruthy();

    fireEvent.change(input, { target: { value: "rice" } });
    expect(screen.queryByText("UHT milk 6x1L")).toBeNull();
    expect(screen.getByText("Searching…")).toBeTruthy();
  });

  it("supports Arrow keys through the active suggestion", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(suggestionResponse()));
    render(createElement(PriceSearch));
    const input = screen.getByLabelText("Find a product");

    fireEvent.change(input, { target: { value: "milk" } });
    await finishDebounce();
    fireEvent.keyDown(input, { key: "ArrowDown" });

    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-activedescendant")).toBe("price-search-option-1");
    expect(document.getElementById("price-search-option-1")?.getAttribute("aria-selected")).toBe("true");
  });

  it("starts Arrow Up on the last suggestion", async () => {
    const hits = [milkHits[0], { id: 2, name: "Low-fat milk 1L", price: "S$3.25" }];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(suggestionResponse(hits)));
    render(createElement(PriceSearch));
    const input = screen.getByLabelText("Find a product");

    fireEvent.change(input, { target: { value: "milk" } });
    await finishDebounce();
    fireEvent.keyDown(input, { key: "ArrowUp" });

    expect(input.getAttribute("aria-activedescendant")).toBe("price-search-option-2");
  });

  it("keeps the combobox's controlled listbox present while loading", () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(suggestionResponse()));
    render(createElement(PriceSearch));
    const input = screen.getByLabelText("Find a product");

    fireEvent.change(input, { target: { value: "milk" } });

    expect(input.getAttribute("aria-controls")).toBe("price-search-options");
    expect(document.getElementById("price-search-options")?.getAttribute("role")).toBe("listbox");
  });

  it("offers a working next step when suggestions fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
    render(createElement(PriceSearch));
    fireEvent.change(screen.getByLabelText("Find a product"), { target: { value: "milk" } });
    await finishDebounce();

    expect(screen.queryByText("Searching…")).toBeNull();
    expect(screen.getByText(/Press Enter to search/)).toBeTruthy();
  });
});

describe("account alert settings", () => {
  it("restores the saved state when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(createElement(AlertSettingsForm, {
      initial: { subscribed: true, tags: [], items: [] },
      allTags: { groceries: "Groceries" },
    }));

    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText("Couldn’t save. Please try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn off" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });
});

describe("price reversals", () => {
  it("shows the evidence and links to the product instead of showing the example", async () => {
    const { default: ReversalPanel } = await import("../app/components/ReversalPanel");
    const observation = (day: number, price: number) => ({
      observedAt: `2026-12-0${day}T04:00:00Z`, price, retailer: "Test shop",
    });
    const event = { before: observation(1, 8), peak: observation(2, 12), after: observation(4, 8), days: 2 };
    render(createElement(ReversalPanel, { groups: [{
      item: { id: 42, name: "Test rice", category: "Food", unit: "kg", group: "core", switchable: "switchable", history: [] },
      events: [event],
    }] }));
    expect(screen.queryByText("Example")).toBeNull();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/item/42");
    expect(screen.getByText(/Back to the original price/)).toBeTruthy();
    expect(screen.getByText("S$12.00")).toBeTruthy();
    expect(screen.getByText("After 2d")).toBeTruthy();
  });
});

it("counts repeat spikes, shows both price paths and keeps other products visible", async () => {
  const { default: ReversalPanel, MoreReversals } = await import("../app/components/ReversalPanel");
  const { archivedReversal, groupReversals } = await import("../lib/reversals");
  const { item } = archivedReversal();
  const other = { ...item, id: 42, name: "Test water", history: item.history.slice(-3) };
  const groups = groupReversals([other, item], new Date("2026-12-16T12:00:00Z"));
  render(createElement(ReversalPanel, { groups }));
  render(createElement(MoreReversals, { groups }));
  expect(screen.getByText("3 reversals across 2 products in 30 days")).toBeTruthy();
  expect(screen.getAllByText("S$2.60")).toHaveLength(2);
  expect(screen.getByText("S$1.00 → S$3.00 → S$1.00")).toBeTruthy();
  expect(screen.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/item/14781", "/item/42"]);
  expect(screen.queryByText(/Archived case/)).toBeNull();
});

it("keeps archived prices out of the current reversal count", async () => {
  const { default: ReversalPanel } = await import("../app/components/ReversalPanel");
  render(createElement(ReversalPanel, { groups: [] }));
  expect(screen.getByText(/Archived case/)).toBeTruthy();
  expect(screen.queryByText(/across 1 product/)).toBeNull();
});
