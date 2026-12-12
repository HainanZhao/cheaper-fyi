import type { AlertTag } from "./tags";
import { welcomeEmail } from "./email-templates";

/**
 * Email validation + optional sending through Sender.net's transactional API
 * (fetch, no SDK). Message bodies live in lib/email-templates.ts. Without SENDER_API_KEY / SENDER_FROM_EMAIL sending is skipped:
 * signup still succeeds and the subscriber is still stored. Never log the key.
 */

export function isValidEmail(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const email = raw.trim().toLowerCase();
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function normaliseEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Canonical public origin for links in emails and previews. Vercel sets
 * NEXT_PUBLIC_SITE_URL; the fallback keeps local and stray deployments pointing
 * at the real site rather than a preview alias.
 */
export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.cheaper.fyi").replace(/\/$/, "");
}

type SendResult = { sent: true } | { sent: false; reason: string; rejected: boolean };
export type EmailMessage = { subject: string; text: string; html: string };

export function mailConfigured() {
  return Boolean(process.env.SENDER_API_KEY && process.env.SENDER_FROM_EMAIL);
}

/** Each subscriber has a random token, so links don't expose the address and can't be guessed. */
export function unsubscribeUrl(token: string) {
  return `${siteUrl()}/unsubscribe?t=${encodeURIComponent(token)}`;
}

export async function sendEmail(to: string, message: EmailMessage, opts: { unsubscribeToken?: string } = {}): Promise<SendResult> {
  const key = process.env.SENDER_API_KEY;
  const from = process.env.SENDER_FROM_EMAIL;
  if (!key || !from) return { sent: false, reason: "Sender.net is not configured", rejected: true };
  // RFC 8058 one-click unsubscribe: Gmail and Yahoo show their own Unsubscribe button for these.
  const headers = opts.unsubscribeToken
    ? {
        "List-Unsubscribe": `<${siteUrl()}/api/unsubscribe?t=${encodeURIComponent(opts.unsubscribeToken)}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      }
    : undefined;
  try {
    const res = await fetch("https://api.sender.net/v2/message/send", {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        from: { email: from, name: "cheaper.fyi" },
        to: { email: to },
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(headers ? { headers } : {}),
      }),
    });
    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let detail: string | undefined;
      try {
        const parsed = JSON.parse(raw) as { message?: string; errors?: unknown };
        detail = parsed.message || (parsed.errors ? JSON.stringify(parsed.errors) : undefined);
      } catch {
        detail = raw.trim() || undefined;
      }
      if (detail && detail.length > 300) detail = `${detail.slice(0, 300)}...`;
      return { sent: false, reason: `Sender.net returned ${res.status}${detail ? `: ${detail}` : ""}`, rejected: true };
    }
    return { sent: true };
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { sent: false, reason: `Sender.net request did not complete (${msg})`, rejected: false };
  }
}

export function sendWelcomeEmail(to: string, unsubscribeToken: string, tags: readonly AlertTag[], items: { id: number; name: string }[]) {
  return sendEmail(to, welcomeEmail({ unsubscribeToken, tags, items }), { unsubscribeToken });
}
