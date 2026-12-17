import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { decodeCatalogue, prepareCatalogue } from "../lib/build-catalogue";
import { getItems } from "../lib/data";
import { isPublicProduct } from "../lib/catalog-photos";

let directory: string;
const quota = Object.assign(new Error("quota exceeded"), { code: "53000" });
const unavailable = async () => { throw quota; };
const load = async () => getItems();

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "catalogue-test-"));
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await rm(directory, { recursive: true });
});

it("shares only public items and reuses the same catalogue on a database quota error", async () => {
  const read = vi.fn(load);
  const file = await prepareCatalogue(directory, "production:db", read);
  expect(read).toHaveBeenCalledTimes(1);
  const { items } = decodeCatalogue(await readFile(file));
  expect(items.map(item => item.id)).toEqual(getItems().filter(isPublicProduct).map(item => item.id));
  expect(await prepareCatalogue(directory, "production:db", unavailable)).toBe(file);
});

it("never replaces production prices with seed data, a different database or an expired snapshot", async () => {
  await prepareCatalogue(directory, "preview:db", load);
  await expect(prepareCatalogue(directory, "production:db", unavailable)).rejects.toBe(quota);
  vi.useFakeTimers();
  vi.advanceTimersByTime(86401000);
  await expect(prepareCatalogue(directory, "preview:db", unavailable)).rejects.toBe(quota);
});

it("does not mask programming errors, an empty catalogue or a corrupt cache", async () => {
  const file = await prepareCatalogue(directory, "db", load);
  const bug = new Error("missing column");
  await expect(prepareCatalogue(directory, "db", async () => { throw bug; })).rejects.toBe(bug);
  await expect(prepareCatalogue(directory, "db", async () => [])).rejects.toThrow("empty catalogue");
  await writeFile(file, "broken");
  await expect(prepareCatalogue(directory, "db", unavailable)).rejects.toBe(quota);
});
