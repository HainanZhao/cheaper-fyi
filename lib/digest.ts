import { comparableHistory, latestValid, loadChangedItems, majorDrops, type Drop, type Item } from "./data";
import { catalogPhoto, isPublicProduct } from "./catalog-photos";
import { asBrand, type Brand } from "./brand";
import { hasDb, query } from "./db";
import { isValidEmail, sendEmail } from "./email";
import { digestEmail } from "./email-templates";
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

export function digestMessage(drops: Drop[], unsubscribeToken: string, brand: Brand = "cheaper") {
  return digestEmail({
    brand,
    unsubscribeToken,
    drops: drops.map(({ item, latest, high, pct }) => ({
      id: item.id, name: item.name, retailer: item.latest?.retailer ?? "the shop", price: latest, high, pct,
      photo: catalogPhoto(item)?.src ?? null,
    })),
  });
}

function checkConfiguration() {
  if (!process.env.SENDER_API_KEY?.trim()) throw new Error("SENDER_API_KEY is missing");
  if (!isValidEmail(process.env.SENDER_FROM_EMAIL)) throw new Error("SENDER_FROM_EMAIL must be a complete sender address");
  if (!hasDb()) throw new Error("DATABASE_URL is not set");
}

async function today() {
  checkConfiguration();
  const date = singaporeDate.format(new Date());
  const drops = dailyDrops((await loadChangedItems()).filter(isPublicProduct), date);
  return { date, drops };
}

/** Read-only workflow check. Never fetch subscriber addresses, claim a send or call Sender. */
export async function checkDailyDigest() {
  const { date, drops } = await today();
  await query("SELECT tags, item_ids, confirmed_at, last_digest_on, unsub_token FROM subscribers LIMIT 0");
  return { date, eligibleDrops: drops.length, checkOnly: true };
}

export async function sendDailyDigest() {
  const { date, drops } = await today();
  const result = { eligibleDrops: drops.length, sent: 0, failed: 0 };
  if (drops.length === 0) return result;

  await ensureSubscriberSchema();
  const subscribers = await query<{ id: number; email: string; tags: AlertTag[]; item_ids: number[]; unsub_token: string; brand: string }>(
    "SELECT id, email, tags, item_ids, unsub_token, brand FROM subscribers WHERE status = 'subscribed' AND confirmed_at IS NOT NULL AND (last_digest_on IS NULL OR last_digest_on < $1::date)", [date],
  );
  for (const { id, email, tags, item_ids, unsub_token, brand: saved } of subscribers) {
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

    const brand = asBrand(saved);
    const delivery = await sendEmail(email, digestMessage(matches, unsub_token, brand), { unsubscribeToken: unsub_token, brand });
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
