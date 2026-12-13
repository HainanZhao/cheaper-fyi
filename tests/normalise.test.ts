import { describe, expect, it } from "vitest";
import { normaliseName } from "../lib/pricing/check";

describe("normaliseName", () => {
  it("treats multi-packs with and without spaces the same", () => {
    expect(normaliseName("Farmhouse UHT Milk - Fresh 12 x 1L (CTN)")).toContain("12x1l");
    expect(normaliseName("Maggi 2-Minute Instant Noodles - Curry 5 x 79g")).toContain("5x79g");
    expect(normaliseName("12x1l")).toBe(normaliseName("12 x 1 L"));
  });
  it("collapses single pack sizes", () => {
    expect(normaliseName("Chicken Breast 1 KG")).toBe("chicken breast 1kg");
  });
});
