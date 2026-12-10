import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getItems } from "../../../lib/data";
import { hasDb, query } from "../../../lib/db";
import { isValidEmail, mailConfigured, normaliseEmail, sendEmail, sendWelcomeEmail, siteUrl } from "../../../lib/email";
import { ensureSubscriberSchema } from "../../../lib/subscribers";
import { parseAlertTags, type AlertTag } from "../../../lib/tags";

type Subscriber = { id: number; email: string; status: string; tags: AlertTag[]; item_ids: number[] };

function sameChoices<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every((value) => b.includes(value));
}

async function confirmChange(subscriber: Subscriber, tags: AlertTag[], itemIds: number[]) {
  if (!mailConfigured()) {
    return NextResponse.json({ ok: false, error: "confirmation_unavailable" }, { status: 503 });
  }
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const [pending] = await query(
    `INSERT INTO subscriber_preference_changes (subscriber_id, token_hash, tags, item_ids, expires_at)
     VALUES ($1, $2, $3, $4, NOW() + INTERVAL '30 minutes')
     ON CONFLICT (subscriber_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, tags = EXCLUDED.tags,
       item_ids = EXCLUDED.item_ids, expires_at = EXCLUDED.expires_at
     WHERE subscriber_preference_changes.expires_at <= NOW()
     RETURNING subscriber_id`,
    [subscriber.id, hash, tags, itemIds],
  );
  if (!pending) return NextResponse.json({ ok: true, confirmationAlreadyPending: true });
  const result = await sendEmail(subscriber.email, "Confirm your cheaper.fyi alert changes", [
    "Someone requested to update the alert choices for this email address.",
    `Confirm the new choices within 30 minutes: ${siteUrl()}/api/subscribe/preferences?token=${token}`,
    "Ignore this message if you didn’t request the change.",
  ].join("\n\n"));
  if (!result.sent) {
    if (result.rejected) await query("DELETE FROM subscriber_preference_changes WHERE token_hash = $1", [hash]);
    return NextResponse.json({ ok: false, error: "confirmation_unavailable" }, { status: 503 });
  }
  return NextResponse.json({ ok: true, confirmationPending: true });
}

export async function POST(req: Request) {
  let body: { email?: unknown; tags?: unknown; itemIds?: unknown; add?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }
  if (!isValidEmail(body?.email)) {
    return NextResponse.json({ ok: false, error: "invalid_email" }, { status: 400 });
  }
  const tags = body.tags === undefined ? undefined : parseAlertTags(body.tags);
  if (tags === null) return NextResponse.json({ ok: false, error: "invalid_tags" }, { status: 400 });
  const rawIds = body.itemIds;
  if (rawIds !== undefined && (!Array.isArray(rawIds) || rawIds.length > 100 ||
    rawIds.some((id) => !Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647))) {
    return NextResponse.json({ ok: false, error: "invalid_items" }, { status: 400 });
  }
  const itemIds = Array.isArray(rawIds) ? [...new Set<number>(rawIds)] : undefined;
  const email = normaliseEmail(body.email);
  if (!hasDb()) return NextResponse.json({ ok: false, error: "database_not_connected" }, { status: 501 });

  const names = new Map(getItems().map(({ id, name }) => [id, name]));
  const unknown = (itemIds ?? []).filter((id) => !names.has(id));
  if (unknown.length) {
    const rows = await query<{ id: number; name: string }>("SELECT id, name FROM items WHERE id = ANY($1::integer[])", [unknown]);
    if (rows.length !== unknown.length) return NextResponse.json({ ok: false, error: "invalid_items" }, { status: 400 });
    for (const { id, name } of rows) names.set(id, name);
  }

  await ensureSubscriberSchema();
  const [subscriber] = await query<Subscriber>(
    `INSERT INTO subscribers (email, source, tags, item_ids) VALUES ($1, $2, COALESCE($3::text[], '{}'), COALESCE($4::integer[], '{}'))
     ON CONFLICT (email) DO UPDATE SET status = 'subscribed', tags = COALESCE($3::text[], subscribers.tags),
       item_ids = COALESCE($4::integer[], subscribers.item_ids)
     WHERE subscribers.status = 'unsubscribed'
     RETURNING id, email, status, tags, item_ids`,
    [email, itemIds?.length ? "item" : "homepage", tags ?? null, itemIds ?? null],
  );
  if (!subscriber) {
    const [active] = await query<Subscriber>("SELECT id, email, status, tags, item_ids FROM subscribers WHERE email = $1 AND status = 'subscribed'", [email]);
    if (!active) return NextResponse.json({ ok: false, error: "try_again" }, { status: 409 });
    const add = body.add === true && Boolean(itemIds?.length);
    if (add && !active.tags.length && !active.item_ids.length) {
      return NextResponse.json({ ok: true, alreadySubscribed: true, emailSent: false });
    }
    const nextTags = add ? [...new Set([...active.tags, ...(tags ?? [])])] : tags ?? active.tags;
    const nextIds = add ? [...new Set([...active.item_ids, ...(itemIds ?? [])])] : itemIds ?? active.item_ids;
    if (sameChoices(active.tags, nextTags) && sameChoices(active.item_ids, nextIds)) {
      return NextResponse.json({ ok: true, alreadySubscribed: true, emailSent: false });
    }
    return confirmChange(active, nextTags, nextIds);
  }

  const welcome = await sendWelcomeEmail(subscriber.email, subscriber.tags,
    subscriber.item_ids.map((id) => ({ id, name: names.get(id) ?? `Item ${id}` })));
  return NextResponse.json({
    ok: true,
    email: subscriber.email,
    status: subscriber.status,
    emailSent: welcome.sent,
    ...(welcome.sent ? {} : { emailNote: welcome.reason }),
  });
}
