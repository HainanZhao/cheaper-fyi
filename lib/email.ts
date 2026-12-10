import { ALERT_TAGS, type AlertTag } from "./tags";

/**
 * Email validation + optional SendGrid sending.
 *
 * SendGrid is used only via the HTTP API (fetch, no SDK). If
 * SENDGRID_API_KEY is not set, sending is skipped — signup still
 * succeeds and the subscriber is still stored. Never log the key.
 */

export function isValidEmail(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const email = raw.trim().toLowerCase();
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function normaliseEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://cheaper-fyi.vercel.app").replace(/\/$/, "");
}

type SendResult = { sent: true } | { sent: false; reason: string; rejected: boolean };

export function mailConfigured() {
  return Boolean(process.env.SENDGRID_API_KEY && process.env.SENDGRID_FROM_EMAIL);
}

export function unsubscribeUrl(email: string) {
  return `${siteUrl()}/api/unsubscribe?email=${encodeURIComponent(email)}`;
}

export async function sendEmail(to: string, subject: string, text: string): Promise<SendResult> {
  const key = process.env.SENDGRID_API_KEY;
  const from = process.env.SENDGRID_FROM_EMAIL;
  if (!key || !from) return { sent: false, reason: "SendGrid is not configured", rejected: true };
  try {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: from, name: "cheaper.fyi" },
        subject,
        content: [{ type: "text/plain", value: text }],
      }),
    });
    if (!res.ok) return { sent: false, reason: `SendGrid returned ${res.status}`, rejected: true };
    return { sent: true };
  } catch {
    return { sent: false, reason: "SendGrid request did not complete", rejected: false };
  }
}

export function sendWelcomeEmail(to: string, tags: readonly AlertTag[], items: { id: number; name: string }[]) {
  return sendEmail(to, "You're subscribed to cheaper.fyi price alerts", [
    "You're subscribed to cheaper.fyi, the Singapore price tracker.",
    ...(tags.length ? [`Categories: ${tags.map((tag) => ALERT_TAGS[tag]).join(", ")}`] : []),
    ...(items.length ? [`Products: ${items.map(({ id, name }) => `${name} (${siteUrl()}/item/${id})`).join(", ")}`] : []),
    ...(!tags.length && !items.length ? ["All categories"] : []),
    "We send one email on days with a major price drop matching your alerts.",
    `Unsubscribe: ${unsubscribeUrl(to)}`,
  ].join("\n\n"));
}
