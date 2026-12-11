import Link from "next/link";
import { getAlertSettings } from "../../lib/account";
import { authConfigured, signedInEmail } from "../../lib/auth";
import { hasDb } from "../../lib/db";
import { ALERT_TAGS } from "../../lib/tags";
import { AlertSettingsForm, GoogleSignIn, SignOut } from "../components/AccountControls";

export const dynamic = "force-dynamic";
export const metadata = { title: "My alerts — cheaper.fyi", robots: { index: false } };

const ERRORS: Record<string, string> = {
  AccessDenied: "Google didn’t confirm that email address, so we couldn’t sign you in.",
  OAuthCallback: "Google sign-in was cancelled or timed out. Please try again.",
};

export default async function Account({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!authConfigured()) {
    return (
      <section className="account-panel">
        <h1>My alerts</h1>
        <p className="muted">Sign-in isn’t available yet. You can still <Link href="/#alerts">get alerts by email</Link>.</p>
      </section>
    );
  }
  const email = await signedInEmail();
  if (!email) {
    return (
      <section className="account-panel">
        <h1>Manage your price alerts</h1>
        <p className="muted">Sign in to choose which products and categories you hear about, or stop the emails. We only use your Google account’s name and email address.</p>
        {error && <p className="error" role="alert">{ERRORS[error] ?? "Sign-in didn’t work. Please try again."}</p>}
        <GoogleSignIn />
        <p className="muted small">Prefer not to sign in? <Link href="/#alerts">Get alerts with just your email</Link>.</p>
      </section>
    );
  }
  if (!hasDb()) {
    return (
      <section className="account-panel">
        <h1>My alerts</h1>
        <p className="muted">Alerts are temporarily unavailable. Please try again later.</p>
      </section>
    );
  }
  const settings = await getAlertSettings(email);
  return (
    <section className="account-panel account-wide">
      <div className="account-head">
        <div>
          <h1>My alerts</h1>
          <p className="muted">Signed in as {email}</p>
        </div>
        <SignOut />
      </div>
      <AlertSettingsForm initial={settings} allTags={ALERT_TAGS} />
    </section>
  );
}
