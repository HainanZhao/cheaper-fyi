import { createHash } from "node:crypto";
import { brandName, requestBrand } from "../../../../lib/brand";
import { hasDb, query } from "../../../../lib/db";

const validToken = (token: unknown): token is string => typeof token === "string" && /^[a-f0-9]{64}$/.test(token);

function page(req: Request, title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><main style="max-width:36rem;margin:4rem auto;padding:0 1rem;font-family:system-ui"><h1>${title}</h1>${body}<p><a href="/">Back to ${brandName(requestBrand(req))}</a></p></main></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } },
  );
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token");
  if (!validToken(token)) return page(req, "Invalid confirmation link", "<p>Request another link from the alert signup form.</p>", 400);
  return page(req, "Confirm new alert choices",
    `<p>Save the item and category choices from your recent request.</p><form method="post" action="/api/subscribe/preferences"><input type="hidden" name="token" value="${token}"><button type="submit">Update my alerts</button></form>`);
}

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = form?.get("token");
  if (!validToken(token)) return page(req, "Invalid confirmation link", "<p>Request another link from the alert signup form.</p>", 400);
  if (!hasDb()) return page(req, "Alerts unavailable", "<p>Try again later.</p>", 503);
  const hash = createHash("sha256").update(token).digest("hex");
  const [updated] = await query(
    `WITH change AS (
       DELETE FROM subscriber_preference_changes WHERE token_hash = $1 AND expires_at > NOW()
       RETURNING subscriber_id, tags, item_ids
     )
     UPDATE subscribers SET tags = change.tags, item_ids = change.item_ids
     FROM change WHERE subscribers.id = change.subscriber_id AND subscribers.status = 'subscribed'
     RETURNING subscribers.id`,
    [hash],
  );
  return updated
    ? page(req, "Alerts updated", "<p>Your new item and category choices are saved.</p>")
    : page(req, "Confirmation link expired", "<p>Request another link from the alert signup form.</p>", 410);
}
