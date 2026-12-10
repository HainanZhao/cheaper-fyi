import { NextResponse } from "next/server";
import { hasDb, query } from "../../../lib/db";
import { isValidEmail, normaliseEmail, sendWelcomeEmail } from "../../../lib/email";

const CREATE_SUBSCRIBERS = `
  CREATE TABLE IF NOT EXISTS subscribers (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed','unsubscribed')),
    source TEXT NOT NULL DEFAULT 'homepage'
  );`;

/**
 * POST /api/subscribe { email } — daily major-drops email signup.
 * Stores the subscriber in Postgres. If SENDGRID_API_KEY is set, sends a
 * welcome email; if not, signup still succeeds (emailSent: false) — never
 * fail signup for a missing mail key, and never invent a send.
 * Without DATABASE_URL there is nowhere to store the subscriber, so this
 * returns 501 until Neon is connected and seeded.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  const raw = (body as { email?: unknown } | null)?.email;
  if (!isValidEmail(raw)) {
    return NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400 });
  }
  const email = normaliseEmail(raw);
  if (!hasDb()) {
    return NextResponse.json(
      { ok: false, error: "database_not_connected", detail: "Neon Postgres is not connected yet — subscriptions cannot be stored." },
      { status: 501 },
    );
  }
  await query(CREATE_SUBSCRIBERS);
  const rows = await query<{ email: string; status: string }>(
    `INSERT INTO subscribers (email, source) VALUES ($1, 'homepage')
     ON CONFLICT (email) DO UPDATE SET status = 'subscribed'
     RETURNING email, status`,
    [email],
  );
  const welcome = await sendWelcomeEmail(email);
  return NextResponse.json({
    ok: true,
    email: rows[0]?.email ?? email,
    status: rows[0]?.status ?? "subscribed",
    emailSent: welcome.sent,
    ...(welcome.sent ? {} : { emailNote: welcome.reason ?? "welcome email not sent" }),
  });
}
