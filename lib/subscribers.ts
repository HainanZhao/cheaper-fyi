import { query } from "./db";

export async function ensureSubscriberSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS subscribers (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed','unsubscribed')),
      source TEXT NOT NULL DEFAULT 'homepage'
    );
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS item_ids INTEGER[] NOT NULL DEFAULT '{}';
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS last_digest_on DATE;
    -- Random per-subscriber token for unsubscribe links (volatile default backfills existing rows).
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS unsub_token TEXT NOT NULL UNIQUE
      DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    -- Double opt-in: email signups get alerts only after clicking the emailed confirm link.
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS confirm_token_hash TEXT UNIQUE;
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS confirm_expires_at TIMESTAMPTZ;
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS confirm_sent_at TIMESTAMPTZ;
    -- Which of the site's two domains they signed up on; emails use its name and links.
    ALTER TABLE subscribers ADD COLUMN IF NOT EXISTS brand TEXT NOT NULL DEFAULT 'cheaper';
    CREATE TABLE IF NOT EXISTS subscriber_preference_changes (
      subscriber_id INTEGER PRIMARY KEY REFERENCES subscribers(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      tags TEXT[] NOT NULL,
      item_ids INTEGER[] NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);
}

const TOKEN = /^[a-f0-9]{64}$/;
export const validUnsubToken = (t: unknown): t is string => typeof t === "string" && TOKEN.test(t);

export async function subscriberByToken(token: string) {
  if (!validUnsubToken(token)) return null;
  await ensureSubscriberSchema();
  const [row] = await query<{ email: string; status: string }>("SELECT email, status FROM subscribers WHERE unsub_token = $1", [token]);
  return row ?? null;
}

export async function unsubscribeByToken(token: string): Promise<boolean> {
  if (!validUnsubToken(token)) return false;
  await ensureSubscriberSchema();
  const rows = await query<{ id: number }>(
    `WITH unsubscribed AS (
       UPDATE subscribers SET status = 'unsubscribed' WHERE unsub_token = $1 RETURNING id
     ), removed AS (
       DELETE FROM subscriber_preference_changes USING unsubscribed
       WHERE subscriber_preference_changes.subscriber_id = unsubscribed.id
     )
     SELECT id FROM unsubscribed`,
    [token],
  );
  return rows.length > 0;
}

/** "jane.doe@gmail.com" → "ja•••@gmail.com", enough to recognise without revealing it to whoever holds the link. */
export function maskEmail(email: string) {
  const [user, domain] = email.split("@");
  return `${user.slice(0, 2)}•••@${domain}`;
}

/** Confirms an email signup from the emailed link; returns false if the link is unknown or expired. */
export async function confirmSignup(tokenHash: string): Promise<boolean> {
  await ensureSubscriberSchema();
  const rows = await query<{ id: number }>(
    `UPDATE subscribers SET confirmed_at = NOW(), confirm_token_hash = NULL, confirm_expires_at = NULL
     WHERE confirm_token_hash = $1 AND confirm_expires_at > NOW() AND status = 'subscribed'
     RETURNING id`,
    [tokenHash],
  );
  return rows.length > 0;
}
