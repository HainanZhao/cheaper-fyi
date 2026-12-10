import { comparableHistory, fmt, latestValid, loadItems, majorDrops, type Drop, type Item } from "./data";
import { isPublicProduct } from "./catalog-photos";
import { hasDb, query } from "./db";
import { mailConfigured, sendEmail, siteUrl, unsubscribeUrl } from "./email";
import { ensureSubscriberSchema } from "./subscribers";
import { matchesAlertSubscription, type AlertTag } from "./tags";

const singaporeDate = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeZone: "Asia/Singapore",
});

export function dailyDrops(items: Item[], date: string): Drop[] {
  return majorDrops(items).filter(({ item }) => {
    const latest = item.history.at(-1);
    if (!latest?.method || latest !== latestValid(item) || singaporeDate.format(new Date(latest.observedAt)) !== date) return false;
    const previous = comparableHistory(item).slice(0, -1).findLast((observation) => !observation.excludeFromDrops);
    return previous !== undefined && latest.price < previous.price;
  });
}

export function digestText(email: string, drops: Drop[]) {
  return [
    "Today's price drops on cheaper.fyi",
    ...drops.map(({ item, latest, high, pct }) =>
      `${item.name} at ${item.latest?.retailer}\n${fmt(latest)} · ${pct.toFixed(0)}% below its 30-day high of ${fmt(high)}\n${siteUrl()}/item/${item.id}`,
    ),
    `Unsubscribe: ${unsubscribeUrl(email)}`,
  ].join("\n\n");
}

export async function sendDailyDigest() {
  if (!mailConfigured()) return { skipped: "SendGrid is not configured", sent: 0, failed: 0 };
  if (!hasDb()) throw new Error("DATABASE_URL is not set");

  const date = singaporeDate.format(new Date());
  const drops = dailyDrops((await loadItems()).filter(isPublicProduct), date);
  const result = { sent: 0, failed: 0 };
  if (drops.length === 0) return result;

  await ensureSubscriberSchema();
  const subscribers = await query<{ id: number; email: string; tags: AlertTag[]; item_ids: number[] }>(
    "SELECT id, email, tags, item_ids FROM subscribers WHERE status = 'subscribed' AND (last_digest_on IS NULL OR last_digest_on < $1::date)", [date],
  );
  for (const { id, email, tags, item_ids } of subscribers) {
    const matches = drops.filter(({ item }) => matchesAlertSubscription(item, tags, item_ids));
    if (!matches.length) continue;
    const [claim] = await query(
      `UPDATE subscribers SET last_digest_on = $2::date
       WHERE id = $1 AND status = 'subscribed' AND (last_digest_on IS NULL OR last_digest_on < $2::date)
         AND tags = $3::text[] AND item_ids = $4::integer[]
       RETURNING id`,
      [id, date, tags, item_ids],
    );
    if (!claim) continue;

    const delivery = await sendEmail(email, "Today's cheaper.fyi price drops", digestText(email, matches));
    if (delivery.sent) {
      result.sent++;
    } else {
      result.failed++;
      // A network error leaves delivery uncertain. Keep the claim to avoid a duplicate.
      if (delivery.rejected) await query("UPDATE subscribers SET last_digest_on = NULL WHERE id = $1 AND last_digest_on = $2::date", [id, date]);
      console.error(delivery.reason);
    }
  }
  return result;
}
