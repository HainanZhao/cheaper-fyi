import { NextResponse } from "next/server";
import { hasDb, query } from "../../../lib/db";
import { isValidEmail, normaliseEmail } from "../../../lib/email";

const CREATE_SUBSCRIBERS = `
  CREATE TABLE IF NOT EXISTS subscribers (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed','unsubscribed')),
    source TEXT NOT NULL DEFAULT 'homepage'
  );`;

async function doUnsubscribe(email: string) {
  if (!hasDb()) {
    return { ok: false, error: "database_not_connected", status: 501 };
  }
  await query(CREATE_SUBSCRIBERS);
  const rows = await query<{ email: string }>(
    `UPDATE subscribers SET status = 'unsubscribed' WHERE email = $1 RETURNING email`,
    [email],
  );
  return { ok: true, found: rows.length > 0, status: 200 };
}

/** POST /api/unsubscribe { email } */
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
  const result = await doUnsubscribe(normaliseEmail(raw));
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, unsubscribed: true, found: result.found });
}

/** GET /api/unsubscribe?email=… — the link in emails. Marks unsubscribed and shows a plain confirmation page. */
export async function GET(req: Request) {
  const email = new URL(req.url).searchParams.get("email") ?? "";
  if (!isValidEmail(email)) {
    return new Response("Invalid or missing email address.", { status: 400, headers: { "Content-Type": "text/plain" } });
  }
  const result = await doUnsubscribe(normaliseEmail(email));
  if (!result.ok) {
    return new Response("Unsubscribe is unavailable right now — the database is not connected yet.", {
      status: 501,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return new Response(
    `<!doctype html><html><body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px">` +
      `<h1>Unsubscribed</h1><p>${normaliseEmail(email)} will no longer get the cheaper.fyi daily drops email.</p>` +
      `<p><a href="/">Back to cheaper.fyi</a></p></body></html>`,
    { headers: { "Content-Type": "text/html" } },
  );
}
