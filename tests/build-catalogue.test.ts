import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prepareCatalogue } from "../lib/build-catalogue";
import { decodeSnapshot, downloadSnapshot, encodeSnapshot, publishCatalogue } from "../lib/catalogue";
import { getItems, loadChangedItems } from "../lib/data";
import { query } from "../lib/db";
import { directoryStore, StoreConflictError } from "../lib/object-store";

vi.mock("../lib/db", () => ({ hasDb: () => true, query: vi.fn() }));

const HOUR = 3600_000;
let directory: string;
let rows: { item_id: number; observed_at: Date; price_sgd: string }[];
const observe = (item_id: number, hoursAgo: number, price: number) => ({
  item_id, observed_at: new Date(Date.now() - hoursAgo * HOUR), price_sgd: String(price),
  retailer: "Shop", source_url: "https://shop.test/a", exclude_from_drops: false, exclude_reason: null, method: "feed", note: null,
});
const prices = async () => (await downloadSnapshot())!.items.map(item => item.history.map(h => h.price));

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "catalogue-test-"));
  vi.stubEnv("CATALOGUE_DIR", directory);
  rows = [observe(90001, 100, 5), observe(90001, 30, 4), observe(90002, 30, 9)];
  vi.mocked(query).mockImplementation(async (sql, params = []) => {
    if (sql.includes("FROM items")) return [90001, 90002].map(id => ({ id, name: `Item ${id}`, category: "Food", unit: "each", grp: "core", switchable: "switchable" }));
    const since = sql.includes("observed_at >=") ? Date.parse(params[0] as string) : 0;
    return rows.filter(row => row.observed_at.getTime() >= since);
  });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
  await rm(directory, { recursive: true });
});

it("adds new prices without reading old history again, unless a full rebuild is requested", async () => {
  await publishCatalogue();
  expect(await prices()).toEqual([[5, 4], [9]]);

  rows[0].price_sgd = "50"; // an edit to an old row
  rows.push(observe(90001, 0, 3));
  await publishCatalogue();
  expect(await prices()).toEqual([[5, 4, 3], [9]]);
  await publishCatalogue();
  expect(await prices()).toEqual([[5, 4, 3], [9]]);

  await publishCatalogue({ full: true });
  expect(await prices()).toEqual([[50, 4, 3], [9]]);
});

it("keeps both shards' prices when they publish at the same time", async () => {
  await publishCatalogue();
  const reads = vi.mocked(query).getMockImplementation()!;
  let raced = false;
  vi.mocked(query).mockImplementation(async (sql, params) => {
    const result = await reads(sql, params);
    if (!raced && sql.includes("FROM observations")) {
      raced = true;
      rows.push(observe(90002, 0, 8));
      await publishCatalogue();
    }
    return result;
  });
  await publishCatalogue();
  expect(await prices()).toEqual([[5, 4], [9, 8]]);
});

it("keeps the published catalogue when the database fails or returns nothing", async () => {
  await publishCatalogue();
  vi.mocked(query).mockRejectedValue(new Error("quota exceeded"));
  await expect(publishCatalogue()).rejects.toThrow("quota exceeded");
  vi.mocked(query).mockResolvedValue([]);
  await expect(publishCatalogue()).rejects.toThrow("empty catalogue");
  expect(await prices()).toEqual([[5, 4], [9]]);
});

it("rejects a write based on an outdated version", async () => {
  const store = directoryStore(directory);
  await store.write("a", Buffer.from("1"), null);
  await expect(store.write("a", Buffer.from("2"), null)).rejects.toBeInstanceOf(StoreConflictError);
  await store.write("a", Buffer.from("2"), await store.version("a"));
  expect(Buffer.from((await store.read("a"))!).toString()).toBe("2");
});

it("builds without touching the database once a catalogue is published", async () => {
  const file = join(directory, "build", "catalogue.gz");
  const snapshot = { savedAt: Date.now(), items: getItems() };
  const database = vi.fn(async () => snapshot);
  await prepareCatalogue(file, async () => snapshot, database);
  expect(database).not.toHaveBeenCalled();
  expect(decodeSnapshot(await readFile(file)).items).toHaveLength(snapshot.items.length);

  await prepareCatalogue(file, async () => null, database);
  await prepareCatalogue(file, async () => { throw new Error("storage down"); }, database);
  expect(database).toHaveBeenCalledTimes(2);
  await expect(prepareCatalogue(file, async () => null, async () => { throw new Error("quota"); })).rejects.toThrow("quota");
  expect(() => decodeSnapshot(encodeSnapshot({ savedAt: 1, items: [] }))).toThrow("Invalid");
});

it("loads no history for alerts when no price moved", async () => {
  vi.mocked(query).mockResolvedValue([]);
  expect(await loadChangedItems()).toEqual([]);
  expect(query).toHaveBeenCalledTimes(1);
});

it("restores every observation exactly, including fields that appear and disappear", () => {
  const base = { observedAt: "2026-12-01T00:00:00.000Z", price: 5, retailer: "A", sourceUrl: "https://a.test", excludeFromDrops: false };
  const history = [
    base,
    { ...base, observedAt: "2026-12-02T00:00:00.000Z", excludeFromDrops: true, excludeReason: "Held", regularPrice: 9 },
    { ...base, observedAt: "2026-12-03T00:00:00.000Z", price: 4 },
  ];
  const item = { ...getItems()[0], history };
  expect(decodeSnapshot(encodeSnapshot({ savedAt: 1, items: [item] })).items[0].history).toStrictEqual(history);
});
