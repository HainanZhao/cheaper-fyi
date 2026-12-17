import { afterEach, describe, expect, it, vi } from "vitest";
import { requestBrand, siteUrl } from "../lib/brand";
import { sendEmail } from "../lib/email";
import { confirmChangeEmail, confirmSignupEmail, digestEmail, welcomeEmail } from "../lib/email-templates";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sendEmail (Sender.net)", () => {
  it("posts text and HTML bodies to the transactional endpoint", async () => {
    vi.stubEnv("SENDER_API_KEY", "test-key");
    vi.stubEnv("SENDER_FROM_EMAIL", "alerts@example.com");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const message = { subject: "Hi", text: "Line one", html: "<p>Line one</p>" };
    expect(await sendEmail("a@b.co", message, { unsubscribeToken: "a".repeat(64) })).toEqual({ sent: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.sender.net/v2/message/send");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ from: { email: "alerts@example.com" }, to: { email: "a@b.co" }, subject: "Hi" });
    expect(body.text).toContain("Line one");
    expect(body.html).toContain("<p>Line one</p>");
    expect(body.headers["List-Unsubscribe"]).toBe(`<${siteUrl()}/api/unsubscribe?t=${"a".repeat(64)}>`);
    expect(body.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("reports Sender.net's error message", async () => {
    vi.stubEnv("SENDER_API_KEY", "k");
    vi.stubEnv("SENDER_FROM_EMAIL", "alerts@example.com");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "The given data was invalid." }), { status: 422 })));
    expect(await sendEmail("a@b.co", { subject: "Hi", text: "x", html: "x" })).toEqual({ sent: false, reason: "Sender.net returned 422: The given data was invalid.", rejected: true });
  });

  it("skips sending when not configured", async () => {
    vi.stubEnv("SENDER_API_KEY", "");
    expect(await sendEmail("a@b.co", { subject: "Hi", text: "x", html: "x" })).toMatchObject({ sent: false, rejected: true });
  });
});

describe("siteUrl", () => {
  it("prefers NEXT_PUBLIC_SITE_URL and drops a trailing slash", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.test/");
    expect(siteUrl()).toBe("https://example.test");
  });
  it("falls back to the canonical domain, never a preview alias", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(siteUrl()).toBe("https://www.cheaper.fyi");
  });
});

describe("two domains", () => {
  const from = (host: string) => requestBrand(new Request("https://internal.test/api/subscribe", { headers: { "x-forwarded-host": host } }));
  it("recognises only our own domains", () => {
    expect(from("www.pricedrop.fyi")).toBe("pricedrop");
    expect(from("pricedrop.fyi")).toBe("pricedrop");
    for (const host of ["www.cheaper.fyi", "pricedrop.fyi.evil.test", "evilpricedrop.fyi", "localhost:3000"]) expect(from(host)).toBe("cheaper");
  });

  it("keeps the name, logo, links and sender on the domain they signed up on", async () => {
    const token = "c".repeat(64);
    const drops = [34, 35].map(id => ({ id, name: `Item ${id}`, retailer: "FairPrice", price: 6, high: 9, pct: 33, photo: "https://store.test/a.webp" }));
    const mails = [
      digestEmail({ brand: "pricedrop", unsubscribeToken: token, drops }),
      welcomeEmail({ brand: "pricedrop", unsubscribeToken: token, tags: [], items: [{ id: 34, name: "Item" }] }),
      confirmSignupEmail({ brand: "pricedrop", confirmUrl: "https://www.pricedrop.fyi/c", follows: [] }),
      confirmChangeEmail({ brand: "pricedrop", confirmUrl: "https://www.pricedrop.fyi/c" }),
    ];
    for (const mail of mails) {
      expect(mail.subject + mail.html + mail.text).not.toContain("cheaper.fyi");
      expect(mail.html).toContain("https://www.pricedrop.fyi/email-pricedrop.png");
    }
    expect(mails[0].html).toContain('src="https://store.test/a.webp"');

    vi.stubEnv("SENDER_API_KEY", "k");
    vi.stubEnv("SENDER_FROM_EMAIL", "alerts@example.com");
    const send = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", send);
    await sendEmail("a@b.co", mails[0], { unsubscribeToken: token, brand: "pricedrop" });
    const body = JSON.parse(send.mock.calls[0][1].body as string);
    expect(body.from.name).toBe("pricedrop.fyi");
    expect(body.headers["List-Unsubscribe"]).toContain("https://www.pricedrop.fyi/api/unsubscribe");
  });
});

describe("email templates", () => {
  const token = "b".repeat(64);
  it("puts an Unsubscribe button and link in alert emails, never the raw address", () => {
    const m = digestEmail({ unsubscribeToken: token, drops: [{ id: 34, name: "Chicken <breast> & co", retailer: "FairPrice", price: 6.95, high: 8.9, pct: 22, photo: "/catalog/34.webp" }] });
    expect(m.subject).toBe("Price drop: Chicken <breast> & co");
    expect(m.html).toContain(`/unsubscribe?t=${token}`);
    expect(m.html).toContain(">Unsubscribe</a>");
    expect(m.html).toContain("Chicken &lt;breast&gt; &amp; co");
    expect(m.html).toContain(`${siteUrl()}/catalog/34.webp`);
    expect(m.text).toContain(`Unsubscribe: ${siteUrl()}/unsubscribe?t=${token}`);
    expect(welcomeEmail({ unsubscribeToken: token, tags: [], items: [] }).html).toContain(">Unsubscribe</a>");
  });
  it("signup confirmation has a confirm button and no unsubscribe (nothing to unsubscribe from yet)", () => {
    const m = confirmSignupEmail({ confirmUrl: "https://x.test/c?token=1", follows: ["Groceries"] });
    expect(m.html).toContain("Yes, send me alerts");
    expect(m.html).not.toContain("/unsubscribe");
  });
});
