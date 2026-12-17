import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkDailyDigest, sendDailyDigest } from "../lib/digest";
import { query } from "../lib/db";
import { loadChangedItems } from "../lib/data";
import { sendEmail } from "../lib/email";

vi.mock("../lib/db", () => ({ hasDb: () => true, query: vi.fn() }));
vi.mock("../lib/data", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/data")>(), loadChangedItems: vi.fn(),
}));
vi.mock("../lib/email", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/email")>(), sendEmail: vi.fn(),
}));

beforeEach(() => {
  vi.stubEnv("SENDER_API_KEY", "test-key");
  vi.stubEnv("SENDER_FROM_EMAIL", "alerts@example.com");
  vi.mocked(loadChangedItems).mockResolvedValue([]);
  vi.mocked(query).mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it.each(["", "example.com"])("fails instead of silently skipping an invalid sender address (%s)", async from => {
  vi.stubEnv("SENDER_FROM_EMAIL", from);
  await expect(sendDailyDigest()).rejects.toThrow("SENDER_FROM_EMAIL");
  expect(query).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
});

it("fails when the provider key is missing", async () => {
  vi.stubEnv("SENDER_API_KEY", "");
  await expect(sendDailyDigest()).rejects.toThrow("SENDER_API_KEY");
});

it("treats a day without matching drops as a successful run", async () => {
  expect(await sendDailyDigest()).toMatchObject({ eligibleDrops: 0, sent: 0, failed: 0 });
  expect(sendEmail).not.toHaveBeenCalled();
});

it("checks a qualifying price without reading subscribers or sending mail", async () => {
  const shop = { retailer: "FairPrice", method: "fairprice", sourceUrl: "https://www.fairprice.com.sg/product/test", imageHash: "test" };
  const latest = { ...shop, price: 8, observedAt: new Date().toISOString() };
  vi.mocked(loadChangedItems).mockResolvedValue([{
    id: 5, name: "Oil", category: "Food", unit: "1L", group: "core", switchable: "switchable", latest,
    history: [{ ...shop, price: 10, observedAt: new Date(Date.now() - 86400000).toISOString() }, latest],
  }]);
  expect(await checkDailyDigest()).toMatchObject({ checkOnly: true, eligibleDrops: 1 });
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(expect.stringMatching(/^SELECT .* FROM subscribers LIMIT 0$/));
  expect(sendEmail).not.toHaveBeenCalled();
});
