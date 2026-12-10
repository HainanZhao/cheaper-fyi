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
    CREATE TABLE IF NOT EXISTS subscriber_preference_changes (
      subscriber_id INTEGER PRIMARY KEY REFERENCES subscribers(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      tags TEXT[] NOT NULL,
      item_ids INTEGER[] NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
  `);
}
