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

export type SendResult = { sent: boolean; reason?: string };

/** Send the welcome/confirmation email. Returns {sent:false} (never throws) on any failure. */
export async function sendWelcomeEmail(to: string): Promise<SendResult> {
  const key = process.env.SENDGRID_API_KEY;
  if (!key) return { sent: false, reason: "SENDGRID_API_KEY not set" };
  const from = process.env.SENDGRID_FROM_EMAIL;
  if (!from) return { sent: false, reason: "SENDGRID_FROM_EMAIL not set" };
  const unsubscribeUrl = `${siteUrl()}/api/unsubscribe?email=${encodeURIComponent(to)}`;
  try {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: to }] }],
        from: { email: from, name: "cheaper.fyi" },
        subject: "You're subscribed to cheaper.fyi daily drops",
        content: [
          {
            type: "text/plain",
            value:
              "You're subscribed to cheaper.fyi — Singapore price tracker.\n\n" +
              "We'll email you the major drops (Switchable items, 15%+ below their 30-day high) once a day, when there are any.\n\n" +
              `Unsubscribe any time: ${unsubscribeUrl}\n`,
          },
          {
            type: "text/html",
            value:
              `<p>You're subscribed to <strong>cheaper.fyi</strong> — Singapore price tracker.</p>` +
              `<p>We'll email you the major drops (Switchable items, 15%+ below their 30-day high) once a day, when there are any.</p>` +
              `<p><a href="${unsubscribeUrl}">Unsubscribe</a></p>`,
          },
        ],
      }),
    });
    if (!res.ok) return { sent: false, reason: `SendGrid returned ${res.status}` };
    return { sent: true };
  } catch {
    return { sent: false, reason: "SendGrid request failed" };
  }
}
