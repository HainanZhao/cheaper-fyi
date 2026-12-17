import { getItems } from "./data";
import type { Brand } from "./brand";
import { query } from "./db";
import { ensureSubscriberSchema } from "./subscribers";
import type { AlertTag } from "./tags";

export type AlertSettings = { subscribed: boolean; tags: AlertTag[]; items: { id: number; name: string }[] };
type Row = { id: number; status: string; tags: AlertTag[]; item_ids: number[]; unsub_token: string; confirmed_at: string | null };

export async function itemNames(ids: number[]): Promise<Map<number, string> | null> {
  const names = new Map(getItems().filter((i) => ids.includes(i.id)).map((i) => [i.id, i.name] as const));
  const missing = ids.filter((id) => !names.has(id));
  if (missing.length) {
    const rows = await query<{ id: number; name: string }>("SELECT id, name FROM items WHERE id = ANY($1::integer[])", [missing]);
    if (rows.length !== missing.length) return null;
    for (const { id, name } of rows) names.set(id, name);
  }
  return names;
}

export async function getAlertSettings(email: string): Promise<AlertSettings> {
  await ensureSubscriberSchema();
  const [row] = await query<Row>("SELECT id, status, tags, item_ids, unsub_token, confirmed_at FROM subscribers WHERE email = $1", [email]);
  if (!row) return { subscribed: false, tags: [], items: [] };
  const names = (await itemNames(row.item_ids)) ?? new Map<number, string>();
  return {
    subscribed: row.status === "subscribed" && row.confirmed_at !== null,
    tags: row.tags,
    items: row.item_ids.map((id) => ({ id, name: names.get(id) ?? `Item ${id}` })),
  };
}

/** Saves the signed-in user's choices; returns the token when this turned alerts on (for a welcome email). */
export async function saveAlertSettings(email: string, next: { subscribed: boolean; tags: AlertTag[]; itemIds: number[] }, brand: Brand) {
  await ensureSubscriberSchema();
  const [before] = await query<Row>("SELECT id, status, tags, item_ids, unsub_token, confirmed_at FROM subscribers WHERE email = $1", [email]);
  const [after] = await query<Row>(
    `INSERT INTO subscribers (email, source, status, tags, item_ids, confirmed_at, brand) VALUES ($1, 'google', $2, $3::text[], $4::integer[], NOW(), $5)
     ON CONFLICT (email) DO UPDATE SET status = EXCLUDED.status, tags = EXCLUDED.tags, item_ids = EXCLUDED.item_ids,
       confirmed_at = COALESCE(subscribers.confirmed_at, NOW()), confirm_token_hash = NULL, confirm_expires_at = NULL,
       brand = CASE WHEN subscribers.status = 'subscribed' AND subscribers.confirmed_at IS NOT NULL THEN subscribers.brand ELSE EXCLUDED.brand END
     RETURNING id, status, tags, item_ids, unsub_token, confirmed_at`,
    [email, next.subscribed ? "subscribed" : "unsubscribed", next.tags, next.itemIds, brand],
  );
  // Signed-in changes don't need the emailed confirmation; drop any pending one so it can't overwrite these.
  await query("DELETE FROM subscriber_preference_changes WHERE subscriber_id = $1", [after.id]);
  const turnedOn = after.status === "subscribed" && !(before?.status === "subscribed" && before.confirmed_at);
  return { turnedOnToken: turnedOn ? after.unsub_token : null };
}
