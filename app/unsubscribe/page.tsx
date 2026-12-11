import Link from "next/link";
import { hasDb } from "../../lib/db";
import { maskEmail, subscriberByToken } from "../../lib/subscribers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Unsubscribe — cheaper.fyi", robots: { index: false } };

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ t?: string; done?: string }> }) {
  const { t, done } = await searchParams;
  if (done) {
    return (
      <section className="account-panel">
        <h1>You’re unsubscribed</h1>
        <p className="muted">We won’t send you any more price-drop emails.</p>
        <p>Changed your mind? <Link href="/account">Sign in to turn alerts back on</Link> or sign up again from the <Link href="/#alerts">homepage</Link>.</p>
      </section>
    );
  }
  const subscriber = t && hasDb() ? await subscriberByToken(t) : null;
  if (!subscriber) {
    return (
      <section className="account-panel">
        <h1>This unsubscribe link doesn’t work</h1>
        <p className="muted">It may be incomplete. Use the Unsubscribe button in your latest email, or <Link href="/account">sign in</Link> to manage your alerts.</p>
      </section>
    );
  }
  if (subscriber.status !== "subscribed") {
    return (
      <section className="account-panel">
        <h1>You’re already unsubscribed</h1>
        <p className="muted">{maskEmail(subscriber.email)} doesn’t get price-drop emails.</p>
      </section>
    );
  }
  return (
    <section className="account-panel">
      <h1>Stop price-drop emails?</h1>
      <p className="muted">We’ll stop emailing {maskEmail(subscriber.email)}. You can sign up again any time.</p>
      <form method="post" action={`/api/unsubscribe?t=${encodeURIComponent(t!)}`}>
        <button type="submit" className="btn-primary">Unsubscribe me</button>
      </form>
      <p className="muted small">Just want fewer emails? <Link href="/account">Choose which products and categories you follow</Link>.</p>
    </section>
  );
}
