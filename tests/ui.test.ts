// @vitest-environment jsdom

import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ItemLink from "../app/components/ItemLink";
import PriceSearch from "../app/components/PriceSearch";
import { AlertSettingsForm } from "../app/components/AccountControls";


const navigation = vi.hoisted(() => ({ pending: false, prefetch: vi.fn() }));

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: navigation.pending }),
  default: function MockLink({ href, children, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) {
    const { prefetch: _prefetch, ...anchorProps } = props;
    return createElement("a", { href, ...anchorProps }, children);
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: navigation.prefetch }) }));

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
  navigation.pending = false;
  navigation.prefetch.mockClear();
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

it("counts repeat spikes and shows only the most recent price path per product", async () => {
  const { default: ReversalPanel, MoreReversals } = await import("../app/components/ReversalPanel");
  const { archivedReversal, groupReversals } = await import("../lib/reversals");
  const { item } = archivedReversal();
  const other = { ...item, id: 42, name: "Test water", history: item.history.slice(-3) };
  const groups = groupReversals([other, item], new Date("2026-12-16T12:00:00Z"));
  render(createElement(ReversalPanel, { groups }));
  render(createElement(MoreReversals, { groups }));
  expect(screen.getByText("3 reversals across 2 products in 30 days")).toBeTruthy();
  expect(screen.getAllByText("S$2.60")).toHaveLength(2);
  expect(screen.getByText(/View all 2 reversals/)).toBeTruthy();
  expect(screen.queryByText(/S\$3.00/)).toBeNull();
  expect(screen.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/item/14781", "/item/42"]);
  expect(screen.queryByText(/Archived case/)).toBeNull();
});

it("keeps archived prices out of the current reversal count", async () => {
  const { default: ReversalPanel } = await import("../app/components/ReversalPanel");
  render(createElement(ReversalPanel, { groups: [] }));
  expect(screen.getByText(/Archived case/)).toBeTruthy();
  expect(screen.queryByText(/across 1 product/)).toBeNull();
});

describe("expanded card grids", () => {
  it("renders all 129 extra deal cards on demand and collapses them again", async () => {
    vi.useRealTimers();
    const { default: ExpandCards } = await import("../app/components/ExpandCards");
    const cards = Array.from({ length: 129 }, (_, index) => ({
      id: index + 1, src: "/catalog/1.webp", title: `Product ${index + 1}`, retailer: "Shop",
      price: "S$8.00", high: "S$10.00", pct: 20, fixed: false,
    }));
    const { container } = render(createElement(ExpandCards, { cards }));
    expect(container.querySelectorAll("img")).toHaveLength(0);
    fireEvent.click(screen.getByText("See 129 more"));
    await screen.findByText("Product 129");
    expect(container.querySelectorAll(".product-grid .product-card img")).toHaveLength(129);
    expect(container.querySelector(".product-card del")?.textContent).toBe("S$10.00");
    fireEvent.click(screen.getByText("Show fewer"));
    await screen.findByText("See 129 more");
    expect(container.querySelectorAll(".product-card")).toHaveLength(0);
  });

  it("keeps the product photo and price trace on expanded reversals", async () => {
    vi.useRealTimers();
    const { MoreReversals } = await import("../app/components/ReversalPanel");
    const { archivedReversal } = await import("../lib/reversals");
    const group = archivedReversal();
    const groups = Array.from({ length: 6 }, (_, id) => ({
      ...group, item: { ...group.item, id, name: `Water ${id}` },
    }));
    const { container } = render(createElement(MoreReversals, { groups }));
    fireEvent.click(screen.getByText("See 2 more"));
    await screen.findByText(/Water 5/);
    expect(container.querySelectorAll(".reversal-grid .reversal-prices")).toHaveLength(5);
    expect(container.querySelectorAll(".reversal-grid .reversal-product img")).toHaveLength(5);
  });
});

it("keeps large reversal grids bounded and allows direct page selection and collapse", async () => {
  const { MoreReversals } = await import("../app/components/ReversalPanel");
  const { archivedReversal } = await import("../lib/reversals");
  const group = archivedReversal();
  const groups = Array.from({ length: 170 }, (_, id) => ({
    ...group, item: { ...group.item, id, name: `Water ${id}` },
  }));
  const { container } = render(createElement(MoreReversals, { groups }));
  const visible = () => Array.from(container.querySelectorAll("a"), a => a.getAttribute("href"));
  expect(visible()).toHaveLength(3);
  fireEvent.click(screen.getByText("Browse all 169 products"));
  expect(visible()).toHaveLength(6);
  expect(screen.getByText("Previous").hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText("Next"));
  expect(visible()[0]).toBe("/item/7");
  fireEvent.change(screen.getByLabelText("Reversal page"), { target: { value: "28" } });
  expect(visible()).toEqual(["/item/169"]);
  expect(screen.getByText("Next").hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText("Previous"));
  expect(visible()).toHaveLength(6);
  fireEvent.click(screen.getByText("Show fewer"));
  expect(visible()).toEqual(["/item/1", "/item/2", "/item/3"]);
});

describe("product navigation", () => {
  const link = () => createElement(ItemLink, { itemName: "Fresh milk", href: "/item/2" }, "Open milk");

  it("only shows the selected product skeleton during navigation", () => {
    const view = render(link());
    expect(screen.queryByRole("status")).toBeNull();
    navigation.pending = true;
    view.rerender(link());
    expect(screen.getByRole("status").textContent).toContain("Loading price history");
    expect(screen.getByRole("heading", { name: "Fresh milk" })).toBeTruthy();
    expect(document.querySelector(".item-pending .skeleton-chart")).toBeTruthy();
    expect(document.querySelector(".item-pending .skeleton-price")).toBeTruthy();
    navigation.pending = false;
    view.rerender(link());
    expect(document.querySelector(".item-pending")).toBeNull();
  });

  it("shows the last checked price and estimate while history and actions load", () => {
    navigation.pending = true;
    render(createElement(ItemLink, {
      itemName: "Fresh milk", href: "/item/2",
      preview: { price: "S$3.20", retailer: "Shop", observedAt: "2026-12-12T00:00:00Z", age: 4, usage: "Weekly purchase", saving: "↓ 20% · S$0.80 below the adjusted 30-day high", high: 4 },
    }, "Open milk"));
    const page = document.querySelector(".item-pending")!;
    expect(page.querySelectorAll(".fact")).toHaveLength(3);
    expect(page.querySelectorAll(".fact[aria-hidden=true]")).toHaveLength(1);
    for (const text of ["S$3.20", "at Shop", "Weekly purchase", "Not confirmed for 4 days", "S$4.00", /↓ 20% · S\$0.80/]) {
      expect(screen.getByText(text).closest(".skeleton, [aria-hidden=true]")).toBeNull();
    }
    expect(page.querySelector(".price-checked time")?.textContent).toBe("12 Dec 2026");
    expect(page.querySelector(".fact .warn")?.textContent).toContain("4 days");
    for (const selector of [".cta", ".item-alert-link"]) {
      expect(page.querySelector(selector)?.classList.contains("skeleton")).toBe(true);
    }
  });

  it("waits for deliberate focus and cancels brief visits", () => {
    render(link());
    const anchor = screen.getByRole("link");
    fireEvent.focus(anchor);
    fireEvent.blur(anchor);
    vi.advanceTimersByTime(100);
    expect(navigation.prefetch).not.toHaveBeenCalled();
    fireEvent.focus(anchor);
    vi.advanceTimersByTime(100);
    expect(navigation.prefetch).toHaveBeenCalledWith("/item/2");
  });
});
