export const ALERT_TAGS = {
  groceries: "Groceries",
  bubbletea: "Bubble tea",
  beer: "Beer",
  household: "Household supplies",
  personal: "Personal care",
  health: "Health",
  baby: "Baby & childcare",
  pets: "Pet supplies",
  stationery: "Stationery",
  furniture: "Furniture",
  appliances: "Appliances",
  electronics: "Electronics",
  shoes: "Shoes",
  fitness: "Fitness",
  transport: "Transport",
  bills: "Bills & subscriptions",
  outings: "Days out",
} as const;

export type AlertTag = keyof typeof ALERT_TAGS;

const CATEGORY_TAGS: Record<string, AlertTag> = {
  Food: "groceries",
  "Bubble tea": "bubbletea",
  Beer: "beer",
  "Household Durables & Services": "household",
  "Miscellaneous Goods & Services": "personal",
  Health: "health",
  Education: "baby",
  "Pet supplies": "pets",
  Stationery: "stationery",
  Furniture: "furniture",
  "Information & Communication": "electronics",
  "Electronics accessories": "electronics",
  Laptops: "electronics",
  Phones: "electronics",
  "Clothing & Footwear": "shoes",
  "Fitness equipment": "fitness",
  "Recreation, Sport & Culture": "fitness",
  Transport: "transport",
  "Housing & Utilities": "bills",
};

const PRODUCT_TAGS: Partial<Record<number, AlertTag[]>> = {
  7: ["bills"],
  9: ["bills"],
  13: ["baby"],
  14: ["outings"],
  16: ["appliances"],
  17: ["appliances"],
  18: ["appliances"],
  22: ["appliances"],
  25: ["transport"],
  29: ["shoes", "fitness"],
  32: ["baby"],
  50: ["bills"],
  52: ["appliances"],
  62: ["personal"],
  63: ["personal"],
  64: ["personal"],
  65: ["personal"],
  73: ["outings"],
  74: ["outings"],
  84: ["shoes", "fitness"],
};

export function tagsFor(item: { id: number; category: string }): AlertTag[] {
  return PRODUCT_TAGS[item.id] ?? (Object.hasOwn(CATEGORY_TAGS, item.category) ? [CATEGORY_TAGS[item.category]] : []);
}

export function parseAlertTags(value: unknown): AlertTag[] | null {
  if (!Array.isArray(value) || value.length > Object.keys(ALERT_TAGS).length) return null;
  if (!value.every((tag) => typeof tag === "string" && Object.hasOwn(ALERT_TAGS, tag))) return null;
  return [...new Set(value as AlertTag[])];
}

export function matchesAlertTags(item: { id: number; category: string }, tags: readonly AlertTag[]): boolean {
  return tags.length === 0 || tagsFor(item).some((tag) => tags.includes(tag));
}

export function matchesAlertSubscription(
  item: { id: number; category: string },
  tags: readonly AlertTag[],
  itemIds: readonly number[],
): boolean {
  if (!itemIds.length) return matchesAlertTags(item, tags);
  return itemIds.includes(item.id) || (tags.length > 0 && matchesAlertTags(item, tags));
}
