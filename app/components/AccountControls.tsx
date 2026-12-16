"use client";

import Link from "next/link";
import { signIn, signOut } from "next-auth/react";
import { useEffect, useState } from "react";
import type { AlertSettings } from "../../lib/account";
import type { AlertTag } from "../../lib/tags";

// Off until Google OAuth is set up; it's inlined at build time, so changing it needs a redeploy.
export const signInEnabled = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "1";

export function GoogleSignIn({ callbackUrl = "/account", label = "Sign in with Google" }: { callbackUrl?: string; label?: string }) {
  return (
    <button type="button" className="google-button" onClick={() => signIn("google", { callbackUrl })}>
      <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.6c-.5 2.9-2.2 5.4-4.7 7l7.6 5.9c4.4-4.1 7-10.1 7-17.4z" />
        <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
      </svg>
      {label}
    </button>
  );
}

export function SignOut() {
  return <button type="button" className="button-quiet" onClick={() => signOut({ callbackUrl: "/" })}>Sign out</button>;
}

/** Header link; reads the session client-side so cached pages stay cached. */
export function AccountLink() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!signInEnabled) return;
    fetch("/api/auth/session").then((r) => r.json()).then((s) => setSignedIn(Boolean(s?.user))).catch(() => setSignedIn(false));
  }, []);
  if (!signInEnabled) return null;
  return <Link href="/account">{signedIn ? "My alerts" : "Sign in"}</Link>;
}

/** Returns the signed-in email (or null) once known; undefined while loading. */
export function useSignedInEmail() {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!signInEnabled) return setEmail(null);
    fetch("/api/auth/session").then((r) => r.json()).then((s) => setEmail(s?.user?.email ?? null)).catch(() => setEmail(null));
  }, []);
  return email;
}

export function AlertSettingsForm({ initial, allTags }: { initial: AlertSettings; allTags: Record<AlertTag, string> }) {
  const [settings, setSettings] = useState(initial);
  const [state, setState] = useState<"idle" | "busy" | "saved" | "error">("idle");

  async function save(next: AlertSettings) {
    const previous = settings;
    setSettings(next);
    setState("busy");
    try {
      const res = await fetch("/api/account/alerts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscribed: next.subscribed, tags: next.tags, itemIds: next.items.map((i) => i.id) }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error);
      setSettings({ subscribed: data.subscribed, tags: data.tags, items: data.items });
      setState("saved");
    } catch {
      setSettings(previous);
      setState("error");
    }
  }

  const everything = !settings.tags.length && !settings.items.length;
  const busy = state === "busy";
  return (
    <div className="alert-settings" aria-busy={busy}>
      <div className={`alert-status ${settings.subscribed ? "on" : "off"}`}>
        <div>
          <strong>{settings.subscribed ? "Price-drop emails are on" : "Price-drop emails are off"}</strong>
          <p className="muted small">
            {settings.subscribed
              ? "One email on days a price you follow drops 15% or more. Never more than one a day."
              : "Turn them on to hear about real price drops on what you follow."}
          </p>
        </div>
        <button type="button" className={settings.subscribed ? "button-quiet" : "button"} disabled={busy}
          onClick={() => save({ ...settings, subscribed: !settings.subscribed })}>
          {settings.subscribed ? "Turn off" : "Turn on"}
        </button>
      </div>

      <fieldset disabled={busy || !settings.subscribed}>
        <legend><h2>Products you follow</h2></legend>
        {settings.items.length ? (
          <ul className="followed">
            {settings.items.map((item) => (
              <li key={item.id}>
                <Link href={`/item/${item.id}`}>{item.name}</Link>
                <button type="button" className="link-button" aria-label={`Stop following ${item.name}`}
                  onClick={() => save({ ...settings, items: settings.items.filter((i) => i.id !== item.id) })}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">None yet. Open any product and tap “Follow this product”.</p>
        )}
      </fieldset>

      <fieldset disabled={busy || !settings.subscribed}>
        <legend><h2>Categories</h2></legend>
        <p className="muted small">
          {everything
            ? "You’ll hear about drops in every category. Pick some to narrow it down."
            : settings.tags.length
              ? "You’ll hear about drops in these categories, plus the products above."
              : "Only the products above. Pick categories to hear about more."}
        </p>
        <div className="tag-options account-tags">
          {(Object.entries(allTags) as [AlertTag, string][]).map(([tag, label]) => (
            <label key={tag}>
              <input type="checkbox" checked={settings.tags.includes(tag)} onChange={(e) => {
                const tags = e.target.checked ? [...settings.tags, tag] : settings.tags.filter((t) => t !== tag);
                save({ ...settings, tags });
              }} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="save-state" role="status">
        {state === "busy" ? "Saving…" : state === "saved" ? "Saved." : state === "error" ? "Couldn’t save. Please try again." : ""}
      </p>
    </div>
  );
}
