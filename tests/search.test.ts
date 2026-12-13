import { describe, expect, it } from "vitest";
import { matchesTerms, searchTerms } from "../lib/search";

describe("searchTerms", () => {
  it("lowercases, splits and dedupes", () => {
    expect(searchTerms("  Milo  1KG milo ")).toEqual(["milo", "1kg"]);
  });
  it("drops punctuation but keeps sizes", () => {
    expect(searchTerms("Paul's Fresh Milk 1L")).toEqual(["paul", "s", "fresh", "milk", "1l"]);
    expect(searchTerms("pizza!")).toEqual(["pizza"]);
  });
  it("caps the number of terms", () => {
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(8);
  });
  it("returns nothing for an empty query", () => {
    expect(searchTerms("   ")).toEqual([]);
  });
});

describe("matchesTerms", () => {
  it("requires every term somewhere in the text", () => {
    expect(matchesTerms("Seara Frozen Chicken Breast 1kg Food", ["seara", "1kg"])).toBe(true);
    expect(matchesTerms("Seara Frozen Chicken Breast 1kg Food", ["seara", "pork"])).toBe(false);
  });
});
