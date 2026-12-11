import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirm alerts — cheaper.fyi", robots: { index: false } };

const valid = (t: unknown): t is string => typeof t === "string" && /^[a-f0-9]{64}$/.test(t);

// Confirming takes a button press (POST), so email link scanners can't confirm on someone's behalf.
export default async function ConfirmSignup({ searchParams }: { searchParams: Promise<{ token?: string; done?: string; expired?: string }> }) {
  const { token, done, expired } = await searchParams;
  if (done) {
    return (
      <section className="account-panel">
        <h1>You’re subscribed</h1>
        <p className="muted">We’ll email you on days a price you follow really drops. Every email has an Unsubscribe button.</p>
        <p><Link href="/">Back to today’s prices</Link></p>
      </section>
    );
  }
  if (expired || !valid(token)) {
    return (
      <section className="account-panel">
        <h1>This confirmation link has expired</h1>
        <p className="muted">Links work for 7 days. <Link href="/#alerts">Sign up again</Link> to get a new one.</p>
      </section>
    );
  }
  return (
    <section className="account-panel">
      <h1>Confirm your price alerts</h1>
      <p className="muted">One tap and you’re set. We’ll only email on days a price you follow really drops.</p>
      <form method="post" action="/api/subscribe/confirm">
        <input type="hidden" name="token" value={token} />
        <button type="submit" className="btn-primary">Yes, send me alerts</button>
      </form>
    </section>
  );
}
