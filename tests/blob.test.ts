import { describe, expect, it } from "vitest";
import { blobConfigured, blobPath } from "../lib/blob";

describe("blobPath", () => {
  const hash = "a".repeat(64);
  it("maps content types to extensions", () => {
    expect(blobPath(hash, "image/webp")).toBe(`images/${hash}.webp`);
    expect(blobPath(hash, "image/jpeg")).toBe(`images/${hash}.jpg`);
    expect(blobPath(hash, "image/png")).toBe(`images/${hash}.png`);
  });
  it("rejects unknown types and bad hashes", () => {
    expect(blobPath(hash, "image/gif")).toBeNull();
    expect(blobPath("not-a-hash", "image/webp")).toBeNull();
  });
});

describe("blobConfigured", () => {
  it("is false without a token or store id", () => {
    const saved = { ...process.env };
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    expect(blobConfigured()).toBe(false);
    process.env = saved;
  });
});
