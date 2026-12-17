import { notFound } from "next/navigation";
import { confirmChangeEmail, confirmSignupEmail, digestEmail, welcomeEmail } from "../../lib/email-templates";

export const dynamic = "force-dynamic";

/** Development-only preview of every email template with sample data. */
export default function EmailPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  const token = "0".repeat(64);
  const samples = (["cheaper", "pricedrop"] as const).flatMap((brand) => [
    ["Daily price-drop alert", digestEmail({
      brand,
      unsubscribeToken: token,
      drops: [
        { id: 34, name: "Seara chicken breast 1kg", retailer: "FairPrice", price: 6.95, high: 8.9, pct: 22, photo: "/catalog/34.webp" },
        { id: 18, name: "Washing machine 8kg front load", retailer: "GainCity", price: 499, high: 649, pct: 23, photo: "/catalog/18.webp" },
      ],
    })],
    ["Confirm email signup", confirmSignupEmail({ brand, confirmUrl: "https://www.cheaper.fyi/subscribe/confirm?token=abc", follows: ["Groceries", "Household supplies"] })],
    ["Welcome (signed in with Google)", welcomeEmail({ brand, unsubscribeToken: token, tags: ["groceries"], items: [{ id: 34, name: "Seara chicken breast 1kg" }] })],
    ["Confirm alert changes", confirmChangeEmail({ brand, confirmUrl: "https://www.cheaper.fyi/api/subscribe/preferences?token=abc" })],
  ] as const).map(([label, m]) => [m.subject, label, m] as const);
  return (
    <section>
      <h1>Email previews</h1>
      {samples.map(([, label, m], i) => (
        <div key={i} style={{ margin: "32px 0" }}>
          <h2 style={{ fontSize: 22 }}>{label}</h2>
          <p className="muted small">Subject: {m.subject}</p>
          <iframe title={label} srcDoc={m.html} style={{ width: "100%", maxWidth: 640, height: 720, border: "1px solid var(--line)", borderRadius: 10, background: "#fff" }} />
          <details><summary className="small">Plain-text version</summary><pre style={{ whiteSpace: "pre-wrap" }}>{m.text}</pre></details>
        </div>
      ))}
    </section>
  );
}
