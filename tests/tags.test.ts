import { expect, it } from "vitest";
import { getItems, type Item } from "../lib/data";
import { dailyDrops, digestText } from "../lib/digest";
import { matchesAlertSubscription, matchesAlertTags, parseAlertTags, tagsFor } from "../lib/tags";

it("tags all catalogued items and matches overlapping interests", () => {
  expect(getItems().every((item) => tagsFor(item).length > 0)).toBe(true);
  const shoes = getItems().find((item) => item.id === 29)!;
  expect(tagsFor(shoes)).toEqual(["shoes", "fitness"]);
  expect(matchesAlertTags(shoes, ["fitness", "stationery"])).toBe(true);
  expect(matchesAlertTags(shoes, ["stationery"])).toBe(false);
  expect(matchesAlertTags(shoes, [])).toBe(true);
});

it("accepts an all-categories default and validates tag IDs", () => {
  expect(parseAlertTags([])).toEqual([]);
  expect(parseAlertTags(["shoes", "fitness", "shoes"])).toEqual(["shoes", "fitness"]);
  expect(parseAlertTags(["shoes", "__proto__"])).toBeNull();
  expect(parseAlertTags("shoes")).toBeNull();
});

it("matches item-only, category-only, combined and all-category subscriptions", () => {
  const washer = { id: 18, category: "Household Durables & Services" };
  const shoes = { id: 84, category: "Clothing & Footwear" };
  const rice = { id: 75, category: "Food" };
  expect(matchesAlertSubscription(washer, [], [18])).toBe(true);
  expect(matchesAlertSubscription(shoes, [], [18])).toBe(false);
  expect(matchesAlertSubscription(shoes, ["shoes"], [])).toBe(true);
  expect(matchesAlertSubscription(washer, ["shoes"], [18])).toBe(true);
  expect(matchesAlertSubscription(shoes, ["shoes"], [18])).toBe(true);
  expect(matchesAlertSubscription(rice, ["shoes"], [18])).toBe(false);
  expect(matchesAlertSubscription(rice, [], [])).toBe(true);
});

it("only includes today's confirmed price drops in the digest", () => {
  const sourceUrl = "https://sg.puma.com/sg/en/fixture";
  const retailer = "PUMA Singapore";
  const recent = { price: 65, observedAt: "2026-12-09T16:15:00Z", retailer, sourceUrl, method: "json-ld" };
  const item: Item = {
    id: 29, name: "Running shoes", category: "Clothing & Footwear", group: "durables", unit: "pair", switchable: "switchable",
    history: [{ ...recent, price: 100, observedAt: "2026-12-08T00:00:00Z" }, recent],
    latest: recent,
  };
  const drops = dailyDrops([item], "2026-12-10");
  expect(drops).toHaveLength(1);
  expect(digestText("shopper@example.com", drops)).toContain("Running shoes at PUMA Singapore");
  expect(dailyDrops([item], "2026-12-11")).toHaveLength(0);
  expect(dailyDrops([{ ...item, history: [...item.history, { ...recent, observedAt: "2026-12-10T16:15:00Z" }] }], "2026-12-11")).toHaveLength(0);
  expect(dailyDrops([{ ...item, history: [...item.history, { ...recent, price: 10, excludeFromDrops: true }] }], "2026-12-10")).toHaveLength(0);
  const exact = { ...recent, price: 85 };
  expect(dailyDrops([{ ...item, latest: exact, history: [item.history[0], exact] }], "2026-12-10")).toHaveLength(1);
});
