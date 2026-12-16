"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ALERT_TAGS, type AlertTag } from "../../lib/tags";
import { GoogleSignIn, signInEnabled, useSignedInEmail } from "./AccountControls";

const ERROR_MESSAGES = new Map([
  ["invalid_email", "Check your email address and try again."],
  ["invalid_tags", "Choose from the available categories."],
  ["invalid_items", "Choose an item from the catalog."],
  ["confirmation_unavailable", "We couldn’t send a confirmation link. Please try again later."],
  ["database_not_connected", "Alert signup is temporarily unavailable. Please try again later."],
]);
const RETRY_MESSAGE = "We couldn’t save your subscription. Please try again.";

export default function SubscribeForm({ item }: { item?: { id: number; name: string } }) {
  const [email, setEmail] = useState("");
  const [tags, setTags] = useState<AlertTag[]>([]);
  const [followItem, setFollowItem] = useState(Boolean(item));
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const confirmation = useRef<HTMLParagraphElement>(null);
  const busy = state === "busy";
  const signedInEmail = useSignedInEmail();

  useEffect(() => {
    if (state === "done") confirmation.current?.focus();
  }, [state]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setState("busy");
    setMessage("");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, tags, itemIds: item && followItem ? [item.id] : [], add: followItem }),
      });
      const data = await res.json();
      if (!res.ok || data?.ok !== true) {
        setState("error");
        setMessage(ERROR_MESSAGES.get(data?.error) ?? RETRY_MESSAGE);
        return;
      }
      setState("done");
      const choices = [...(item && followItem ? [item.name] : []), ...tags.map((tag) => ALERT_TAGS[tag])];
      setMessage(data.signupConfirmationPending
        ? "Almost done: check your inbox and tap “Yes, send me alerts” to confirm it’s your email."
        : data.confirmationAlreadySent
        ? "We’ve already sent a confirmation email to that address. Check your inbox (and spam folder)."
        : data.confirmationAlreadyPending
        ? "A confirmation link is already in your inbox. Follow that link or wait for it to expire before choosing again."
        : data.confirmationPending
        ? "Check your inbox to confirm your new alert choices."
        : data.alreadySubscribed
          ? "You already follow these alert choices."
          : `You're subscribed to ${choices.length ? choices.join(", ") : "all categories"}.`);
    } catch {
      setState("error");
      setMessage(RETRY_MESSAGE);
    }
  }

  async function followSignedIn() {
    if (!item || busy) return;
    setState("busy");
    try {
      const res = await fetch("/api/account/alerts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addItemId: item.id }),
      });
      if (!res.ok) throw new Error();
      setState("done");
      setMessage(`You’ll get an email when ${item.name} drops at least 15% below its adjusted 30-day high.`);
    } catch {
      setState("error");
      setMessage(RETRY_MESSAGE);
    }
  }

  if (signedInEmail) {
    return (
      <section className="subscribe" id="alerts" aria-labelledby="alerts-title">
        <div className="subscribe-copy">
          <h2 id="alerts-title">Get price-drop alerts</h2>
          <p className="muted">Signed in as {signedInEmail}.</p>
        </div>
        <div className="subscribe-fields">
          {state === "done" ? (
            <p className="subscription-confirmation" ref={confirmation} tabIndex={-1}>{message} <Link href="/account">Manage my alerts</Link></p>
          ) : (
            <div className="signed-in-actions">
              {item && <button type="button" disabled={busy} onClick={followSignedIn}>{busy ? "Saving…" : "Follow this product"}</button>}
              <Link href="/account" className="manage-link">Manage my alerts</Link>
            </div>
          )}
          <p className="error" role="alert">{state === "error" ? message : ""}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="subscribe" id="alerts" aria-labelledby="alerts-title">
      <div className="subscribe-copy">
        <h2 id="alerts-title">Get price-drop alerts</h2>
        <p className="muted">One email when a product or category you follow drops at least 15% below its adjusted 30-day high. Never more than one a day.</p>
      </div>
      <div className="subscribe-fields">
        {state === "done" ? (
          <p className="subscription-confirmation" ref={confirmation} tabIndex={-1}>{message}</p>
        ) : (
          <form onSubmit={onSubmit} aria-busy={busy}>
            {item && (
              <label className="follow-item">
                <input type="checkbox" checked={followItem} disabled={busy} onChange={(event) => setFollowItem(event.target.checked)} />
                Follow this product
              </label>
            )}
            <details className="alert-preferences">
              <summary>Choose categories <span>{tags.length ? `${tags.length} selected` : followItem ? "Optional" : "All categories"}</span></summary>
              <fieldset disabled={busy}>
                <legend>{followItem ? "Choose categories to follow alongside this product." : "Leave all choices unchecked to follow all categories."}</legend>
                <div className="tag-options">
                  {(Object.entries(ALERT_TAGS) as [AlertTag, string][]).map(([tag, label]) => (
                    <label key={tag}>
                      <input type="checkbox" checked={tags.includes(tag)} onChange={(event) => {
                        const checked = event.target.checked;
                        setTags((selected) => checked ? [...selected, tag] : selected.filter((value) => value !== tag));
                      }} />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </details>
            <label className="subscribe-email-label" htmlFor="subscribe-email">Email address</label>
            <div className="subscribe-email">
              <input
                id="subscribe-email"
                name="email"
                type="email"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                readOnly={busy}
              />
              <button type="submit" disabled={busy}>
                {busy ? "Subscribing…" : "Get price alerts"}
              </button>
            </div>
            <p className="form-note muted">We’ll email a confirmation link and store this address for your selected alerts. Unsubscribe any time.</p>
          </form>
        )}
        {signInEnabled && state !== "done" && signedInEmail === null && (
          <div className="or-google">
            <span>or</span>
            <GoogleSignIn callbackUrl={item ? `/item/${item.id}#alerts` : "/account"} label="Continue with Google" />
          </div>
        )}
        <p className="error" role="alert">{state === "error" ? message : ""}</p>
      </div>
    </section>
  );
}
