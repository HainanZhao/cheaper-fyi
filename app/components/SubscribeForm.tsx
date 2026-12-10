"use client";

import { useState } from "react";

export default function SubscribeForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    setMessage("");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setState("error");
        setMessage(
          data.error === "invalid_email"
            ? "That doesn't look like an email address — check it and try again."
            : data.error === "database_not_connected"
              ? "Subscriptions aren't live yet — the database is still being connected. Please try again later."
              : "Something went wrong — please try again.",
        );
        return;
      }
      setState("done");
      setMessage(
        data.emailSent
          ? `You're subscribed — a welcome email is on its way to ${data.email}.`
          : `You're subscribed (${data.email}). Welcome emails start once sending is configured.`,
      );
    } catch {
      setState("error");
      setMessage("Something went wrong — please try again.");
    }
  }

  if (state === "done") {
    return (
      <div className="subscribe">
        <p>✓ {message}</p>
      </div>
    );
  }

  return (
    <div className="subscribe">
      <h2>Get the daily drops by email</h2>
      <p className="muted">One email a day, only when there is a major drop. No spam, unsubscribe any time.</p>
      <form onSubmit={onSubmit}>
        <input
          type="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="Email address"
        />
        <button type="submit" disabled={state === "busy"}>
          {state === "busy" ? "Subscribing…" : "Subscribe"}
        </button>
      </form>
      {state === "error" && <p className="error">{message}</p>}
    </div>
  );
}
