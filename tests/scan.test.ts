import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { query } from "../lib/db";
import { ensureScanSchema } from "../lib/migrate";
import { checkSource, searchFairPrice, type CheckResult } from "../lib/pricing/check";
import { runScan, SOURCES } from "../lib/pricing/run";

vi.mock("../lib/db", () => ({ hasDb: () => true, query: vi.fn() }));
vi.mock("../lib/migrate", () => ({ ensureScanSchema: vi.fn() }));
vi.mock("../lib/pricing/check", () => ({ checkSource: vi.fn(), findReplacement: vi.fn(), searchFairPrice: vi.fn() }));

const src = SOURCES.find(({ itemId }) => itemId === 75)!;
const photoUrl = "https://www.ikea.com/sg/en/images/products/table.jpg";
const sale: CheckResult = {
  ok: true, itemId: src.itemId, retailer: src.retailer, url: src.url!, price: 12.9,
  excludeFromDrops: false,
  extracted: { name: "LACK side table", price: 12.9, available: true, currency: "SGD", method: "json-ld", imageUrl: photoUrl },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(checkSource).mockResolvedValue(sale);
  vi.mocked(query).mockImplementation(async (sql) => sql.includes("INSERT INTO scan_runs") ? [{ id: 1 }] : []);
});

afterEach(() => vi.unstubAllGlobals());

it("verifies photos in dry runs without touching a configured database", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(
    new Uint8Array([0xff, 0xd8, 0xff, 0xdb]), { headers: { "Content-Type": "Image/JPEG" } },
  )));
  const { summary, outcomes } = await runScan({ dry: true, onlyItems: [src.itemId], runner: "test" });
  expect(summary).toMatchObject({ recorded: 1, images: 1 });
  expect(outcomes[0].image).toMatchObject({ url: photoUrl, hash: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(ensureScanSchema).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

it("registers new catalogue items before saving a price even when its image is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("missing", { status: 404 })));
  const { summary } = await runScan({ dry: false, onlyItems: [src.itemId], runner: "test" });
  expect(summary).toMatchObject({ recorded: 1, images: 0, imageFailures: 1 });
  const calls = vi.mocked(query).mock.calls;
  const registration = calls.findIndex(([sql]) => sql.includes("INSERT INTO items"));
  const observation = calls.findIndex(([sql]) => sql.includes("INSERT INTO observations"));
  expect(registration).toBeGreaterThanOrEqual(0);
  expect(observation).toBeGreaterThan(registration);
  expect(JSON.parse(calls[registration][1]![0] as string)).toEqual([expect.objectContaining({ id: src.itemId })]);
  expect(calls[observation][1]?.slice(-2)).toEqual([null, null]);
});

it("links a previously stored image without redownloading the same URL", async () => {
  const hash = "a".repeat(64);
  vi.mocked(query).mockImplementation(async (sql) => {
    if (sql.includes("FROM observations")) return [{
      item_id: src.itemId, source_url: src.url, price_sgd: "12.90", exclude_from_drops: false,
      image_hash: hash, image_source_url: photoUrl,
    }];
    return sql.includes("INSERT INTO scan_runs") ? [{ id: 1 }] : [];
  });
  vi.stubGlobal("fetch", vi.fn());
  const { summary } = await runScan({ dry: false, onlyItems: [src.itemId], runner: "test" });
  expect(summary).toMatchObject({ images: 1, imageFailures: 0 });
  expect(fetch).not.toHaveBeenCalled();
  const observation = vi.mocked(query).mock.calls.find(([sql]) => sql.includes("INSERT INTO observations"));
  expect(observation?.[1]?.slice(-2)).toEqual([hash, photoUrl]);
});

it("discovers a new in-stock product with a verified photo and skips known SKUs", async () => {
  const url = "https://www.fairprice.com.sg/product/new-a4-paper-80123456";
  const imageUrl = "https://media.nedigital.sg/fairprice/photo.jpg";
  const extracted = { ...sale.extracted, name: "Premium A4 Paper", imageUrl };
  const knownPaper = SOURCES.find(({ itemId }) => itemId === 79)!.url!;
  vi.mocked(searchFairPrice).mockImplementation(async (search) => search === "a4 printer paper" ? [
    { url: knownPaper.replace("double-a-white-paper", "double-a-renamed-paper"), extracted },
    { url: "https://www.fairprice.com.sg/product/printer-80123455", extracted: { ...extracted, name: "Printer" } },
    { url: "https://www.fairprice.com.sg/product/no-photo-80123454", extracted },
    { url, extracted },
  ] : []);
  vi.mocked(checkSource).mockImplementation(async (src) => ({
    ...sale, ...src, extracted: { ...extracted, imageUrl: src.url === url ? imageUrl : undefined },
  }));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(
    new Uint8Array([0xff, 0xd8, 0xff, 0xdb]), { headers: { "Content-Type": "image/jpeg" } },
  )));

  const { summary, additions } = await runScan({ dry: true, discoveryOnly: true, runner: "test" });
  expect(summary.discovered).toBe(1);
  expect(additions).toEqual([{ name: extracted.name, url, price: sale.price }]);
  expect(checkSource).toHaveBeenCalledTimes(2);
  expect(query).not.toHaveBeenCalled();
});

it("rechecks discovered products by their stored URL on subsequent scans", async () => {
  const url = "https://www.fairprice.com.sg/product/new-a4-paper-80123456";
  const name = "Premium A4 Paper";
  vi.mocked(query).mockImplementation(async (sql) => {
    if (sql.includes("FROM discovered_sources")) return [{ item_id: 10000, retailer: "FairPrice", url, product_name: name }];
    return sql.includes("INSERT INTO scan_runs") ? [{ id: 1 }] : [];
  });
  vi.mocked(checkSource).mockResolvedValue({ ok: false, itemId: 10000, retailer: "FairPrice", url, kind: "out_of_stock", error: "Out of stock" });
  await runScan({ dry: false, onlyItems: [10000], runner: "test" });
  expect(checkSource).toHaveBeenCalledWith({ itemId: 10000, retailer: "FairPrice", url, match: [name] }, null);
  expect(searchFairPrice).not.toHaveBeenCalled();
});
