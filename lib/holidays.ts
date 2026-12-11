import data from "../data/holidays.json";

type Holiday = {
  id: string; name: string;
  start?: string; end?: string;
  dates?: Record<string, string>; before?: number; after?: number;
};
export type ActiveHoliday = Pick<Holiday, "id" | "name">;

const DAY = 86_400_000;
// Singapore has no daylight saving, so a fixed +8h gives the local calendar date.
const sgDate = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);

function inRange(today: string, h: Holiday): boolean {
  const md = today.slice(5);
  if (h.start && h.end) return h.start <= h.end ? md >= h.start && md <= h.end : md >= h.start || md <= h.end;
  const t = Date.parse(today);
  // Check last year's date too, so a theme that started in late January can run past New Year.
  const year = Number(today.slice(0, 4));
  return [year - 1, year, year + 1].some((y) => {
    const day = h.dates?.[String(y)];
    if (!day) return false;
    const d = Date.parse(`${y}-${day}`);
    return t >= d - (h.before ?? 0) * DAY && t <= d + (h.after ?? 0) * DAY;
  });
}

/** The holiday whose theme is on today in Singapore, if any (first match wins). */
export function activeHoliday(now = new Date()): ActiveHoliday | null {
  const today = sgDate(now);
  const h = (data.holidays as Holiday[]).find((holiday) => inRange(today, holiday));
  return h ? { id: h.id, name: h.name } : null;
}
