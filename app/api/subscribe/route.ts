import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getItems } from "../../../lib/data";
import { hasDb, query } from "../../../lib/db";
import { isValidEmail, mailConfigured, normaliseEmail, sendEmail } from "../../../lib/email";
import { requestBrand, siteUrl, type Brand } from "../../../lib/brand";
import { ensureSubscriberSchema } from "../../../lib/subscribers";
import { confirmChangeEmail, confirmSignupEmail } from "../../../lib/email-templates";
import { ALERT_TAGS, parseAlertTags, type AlertTag } from "../../../lib/tags";

type Subscriber = { id: number; email: string; status: string; tags: AlertTag[]; item_ids: number[]; unsub_token: string };

function sameChoices<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every((value) => b.includes(value));
}

async function confirmChange(subscriber: Subscriber, tags: AlertTag[], itemIds: number[], brand: Brand) {
  if (!mailConfigured()) {
    console.error("[subscribe] confirmChange unavailable: mail not configured", {
      hasSenderApiKey: Boolean(process.env.SENDER_API_KEY),
      hasSenderFromEmail: Boolean(process.env.SENDER_FROM_EMAIL),
    });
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
  const result = await sendEmail(subscriber.email, confirmChangeEmail({ brand, confirmUrl: `${siteUrl(brand)}/api/subscribe/preferences?token=${token}` }), { brand });
  if (!result.sent) {
    console.error("[subscribe] confirmChange sendEmail failed:", { reason: result.reason, rejected: result.rejected });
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
  const [existing] = await query<Subscriber & { confirmed_at: string | null }>(
    "SELECT id, email, status, tags, item_ids, unsub_token, confirmed_at FROM subscribers WHERE email = $1", [email],
  );
  // Confirmed, active subscribers change choices through the emailed confirmation (or by signing in).
  if (existing?.status === "subscribed" && existing.confirmed_at) {
    const add = body.add === true && Boolean(itemIds?.length);
    if (add && !existing.tags.length && !existing.item_ids.length) {
      return NextResponse.json({ ok: true, alreadySubscribed: true, emailSent: false });
    }
    const nextTags = add ? [...new Set([...existing.tags, ...(tags ?? [])])] : tags ?? existing.tags;
    const nextIds = add ? [...new Set([...existing.item_ids, ...(itemIds ?? [])])] : itemIds ?? existing.item_ids;
    if (sameChoices(existing.tags, nextTags) && sameChoices(existing.item_ids, nextIds)) {
      return NextResponse.json({ ok: true, alreadySubscribed: true, emailSent: false });
    }
    return confirmChange(existing, nextTags, nextIds, requestBrand(req));
  }
  return startSignup(email, tags, itemIds, names, requestBrand(req));
}

/**
 * New, unconfirmed or previously unsubscribed address: nothing is sent to it except one
 * confirmation email, and alerts start only once the owner clicks it. At most one
 * confirmation per hour per address, so the form can't be used to flood someone's inbox.
 */
async function startSignup(email: string, tags: AlertTag[] | undefined, itemIds: number[] | undefined, names: Map<number, string>, brand: Brand) {
  if (!mailConfigured()) {
    console.error("[subscribe] startSignup unavailable: mail not configured", {
      hasSenderApiKey: Boolean(process.env.SENDER_API_KEY),
      hasSenderFromEmail: Boolean(process.env.SENDER_FROM_EMAIL),
    });
    return NextResponse.json({ ok: false, error: "confirmation_unavailable" }, { status: 503 });
  }
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const [pending] = await query<Subscriber>(
    `INSERT INTO subscribers (email, source, tags, item_ids, confirm_token_hash, confirm_expires_at, confirm_sent_at, brand)
     VALUES ($1, $2, COALESCE($3::text[], '{}'), COALESCE($4::integer[], '{}'), $5, NOW() + INTERVAL '7 days', NOW(), $6)
     ON CONFLICT (email) DO UPDATE SET status = 'subscribed', confirmed_at = NULL,
       tags = COALESCE($3::text[], subscribers.tags), item_ids = COALESCE($4::integer[], subscribers.item_ids),
       confirm_token_hash = $5, confirm_expires_at = NOW() + INTERVAL '7 days', confirm_sent_at = NOW(), brand = EXCLUDED.brand
     WHERE (subscribers.status = 'unsubscribed' OR subscribers.confirmed_at IS NULL)
       AND (subscribers.confirm_sent_at IS NULL OR subscribers.confirm_sent_at < NOW() - INTERVAL '1 hour')
     RETURNING id, email, status, tags, item_ids, unsub_token`,
    [email, itemIds?.length ? "item" : "homepage", tags ?? null, itemIds ?? null, hash, brand],
  );
  if (!pending) return NextResponse.json({ ok: true, confirmationAlreadySent: true });
  const follows = [
    ...pending.item_ids.map((id) => names.get(id) ?? `Item ${id}`),
    ...pending.tags.map((tag) => ALERT_TAGS[tag]),
  ];
  const result = await sendEmail(email, confirmSignupEmail({ brand, confirmUrl: `${siteUrl(brand)}/subscribe/confirm?token=${token}`, follows }), { brand });
  if (!result.sent) {
    console.error("[subscribe] startSignup sendEmail failed:", { reason: result.reason, rejected: result.rejected });
    if (result.rejected) await query("UPDATE subscribers SET confirm_sent_at = NULL WHERE id = $1", [pending.id]);
    return NextResponse.json({ ok: false, error: "confirmation_unavailable" }, { status: 503 });
  }
  return NextResponse.json({ ok: true, signupConfirmationPending: true });
}
