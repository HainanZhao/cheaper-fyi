/**
 * HTML + plain-text bodies for every email the site sends. Table layout and inline
 * styles because Gmail/Outlook strip <style> blocks and ignore flexbox/grid.
 * Preview them at /emails in development.
 */
import type { EmailMessage } from "./email";
import { brandName, siteUrl, type Brand } from "./brand";
import { unsubscribeUrl } from "./email";
import { ALERT_TAGS, type AlertTag } from "./tags";

const C = {
  bg: "#f3f8ef", card: "#ffffff", ink: "#12352a", muted: "#52635a", line: "#d5e0d1",
  pine: "#0b6b3d", sun: "#ffc93c", save: "#0b6b3d", saveBg: "#dff2df",
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => `S$${n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function button(href: string, label: string, kind: "primary" | "quiet" = "primary") {
  const style = kind === "primary"
    ? `background:${C.pine};color:${C.card};border:1px solid ${C.pine}`
    : `background:${C.card};color:${C.ink};border:1px solid ${C.line}`;
  return `<a href="${esc(href)}" style="display:inline-block;${style};border-radius:30px;padding:10px 18px;font:700 14px/1 ${FONT};text-decoration:none">${esc(label)}</a>`;
}

function layout(opts: { preheader: string; body: string; unsubscribeToken?: string; brand: Brand }) {
  const { brand } = opts;
  const site = siteUrl(brand), name = brandName(brand);
  const footer = opts.unsubscribeToken
    ? `<p style="margin:0 0 14px">You get this because you signed up for price-drop alerts on ${name}.</p>
       <p style="margin:0">${button(unsubscribeUrl(opts.unsubscribeToken, brand), "Unsubscribe", "quiet")}
       &nbsp; <a href="${site}/account" style="color:${C.muted};font-weight:700">Change my alerts</a></p>`
    : `<p style="margin:0">${name} · Singapore price tracker</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${name}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
  <tr><td style="background:${C.sun};border-radius:14px 14px 0 0;padding:18px 24px">
    <a href="${site}" style="text-decoration:none;color:${C.ink};font:800 22px/1 ${FONT};letter-spacing:-1px">
      <img src="${site}/email-${brand}.png" width="30" height="30" alt="" style="vertical-align:middle;border:0">
      <span style="vertical-align:middle">&nbsp;${brand}<span style="color:${brand === "pricedrop" ? "#b01f12" : C.pine}">.fyi</span></span></a>
  </td></tr>
  <tr><td style="background:${C.card};padding:28px 24px;color:${C.ink};font:16px/1.5 ${FONT}">${opts.body}</td></tr>
  <tr><td style="background:${C.card};border-top:1px solid ${C.line};border-radius:0 0 14px 14px;padding:20px 24px;color:${C.muted};font:13px/1.5 ${FONT}">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

const heading = (text: string) =>
  `<h1 style="margin:0 0 12px;font:800 28px/1.15 ${FONT};letter-spacing:-0.5px;color:${C.ink}">${esc(text)}</h1>`;
const para = (html: string) => `<p style="margin:0 0 16px">${html}</p>`;

export type DigestDrop = {
  id: number; name: string; retailer: string; price: number; high: number; pct: number; photo?: string | null;
};

export function digestEmail({ drops, unsubscribeToken, brand = "cheaper" }: { drops: DigestDrop[]; unsubscribeToken: string; brand?: Brand }): EmailMessage {
  const cards = drops.map((d) => {
    const url = `${siteUrl(brand)}/item/${d.id}`;
    const photo = d.photo
      ? `<td width="88" valign="top" style="padding-right:14px"><a href="${url}"><img src="${esc(new URL(d.photo, siteUrl(brand)).href)}" width="88" height="88" alt="" style="display:block;width:88px;height:88px;object-fit:contain;border-radius:8px;background:#fff;border:1px solid ${C.line}"></a></td>`
      : "";
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;border:1px solid ${C.line};border-radius:10px;background:#fff"><tr><td style="padding:14px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${photo}<td valign="top">
        <a href="${url}" style="color:${C.ink};font-weight:700;text-decoration:none">${esc(d.name)}</a>
        <div style="color:${C.muted};font-size:13px;margin:2px 0 8px">at ${esc(d.retailer)}</div>
        <div><span style="font-size:22px;font-weight:800">${money(d.price)}</span>
          &nbsp;<del style="color:${C.muted};font-size:14px">${money(d.high)}</del></div>
        <div style="margin:8px 0 10px"><span style="display:inline-block;background:${C.saveBg};color:${C.save};border-radius:20px;padding:3px 10px;font-size:13px;font-weight:700">${d.pct.toFixed(0)}% below its adjusted 30-day high</span></div>
        ${button(url, `See it at ${d.retailer}`)}
      </td></tr></table>
    </td></tr></table>`;
  }).join("");
  const n = drops.length;
  const subject = n === 1 ? `Price drop: ${drops[0].name}` : `${n} price drops today on ${brandName(brand)}`;
  return {
    subject,
    html: layout({
      brand,
      preheader: drops.map((d) => `${d.name} ${money(d.price)}`).join(" · "),
      unsubscribeToken,
      body: heading(n === 1 ? "A price you follow dropped" : "Prices you follow dropped")
        + para(`Same product, same shop, compared with the past 30 days. Check the shop's page before you buy — prices can change.`)
        + cards,
    }),
    text: [
      n === 1 ? "A price you follow dropped" : "Prices you follow dropped",
      ...drops.map((d) => `${d.name} at ${d.retailer}\n${money(d.price)} (was ${money(d.high)}) · ${d.pct.toFixed(0)}% below its adjusted 30-day high\n${siteUrl(brand)}/item/${d.id}`),
      `Change my alerts: ${siteUrl(brand)}/account`,
      `Unsubscribe: ${unsubscribeUrl(unsubscribeToken, brand)}`,
    ].join("\n\n"),
  };
}

export function welcomeEmail({ unsubscribeToken, tags, items, brand = "cheaper" }: {
  brand?: Brand; unsubscribeToken: string; tags: readonly AlertTag[]; items: { id: number; name: string }[];
}): EmailMessage {
  const follows = [
    ...items.map((i) => ({ label: i.name, href: `${siteUrl(brand)}/item/${i.id}` })),
    ...tags.map((t) => ({ label: ALERT_TAGS[t], href: null })),
  ];
  const list = follows.length
    ? `<ul style="margin:0 0 18px;padding-left:20px">${follows.map((f) => `<li style="margin:0 0 4px">${f.href ? `<a href="${esc(f.href)}" style="color:${C.save};font-weight:700">${esc(f.label)}</a>` : esc(f.label)}</li>`).join("")}</ul>`
    : para("<strong>Every category</strong> — you'll hear about any big drop we find.");
  return {
    subject: `You're subscribed to ${brandName(brand)} price alerts`,
    html: layout({
      brand,
      preheader: "We'll email you only on days a price you follow really drops.",
      unsubscribeToken,
      body: heading("You're on the list")
        + para("We check the same products at the same shops every morning. When one you follow is really cheaper than over the past month, we send one short email that day. No sale-sign hype, no daily spam.")
        + para("<strong>You're following:</strong>") + list
        + `<p style="margin:0">${button(`${siteUrl(brand)}/account`, "Manage my alerts")}</p>`,
    }),
    text: [
      `You're subscribed to ${brandName(brand)} price alerts.`,
      "We check the same products at the same shops every morning and email you only on days a price you follow really drops.",
      `You're following: ${follows.length ? follows.map((f) => f.label).join(", ") : "every category"}`,
      `Manage my alerts: ${siteUrl(brand)}/account`,
      `Unsubscribe: ${unsubscribeUrl(unsubscribeToken, brand)}`,
    ].join("\n\n"),
  };
}

export function confirmChangeEmail({ confirmUrl, brand = "cheaper" }: { confirmUrl: string; brand?: Brand }): EmailMessage {
  return {
    subject: `Confirm your ${brandName(brand)} alert changes`,
    html: layout({
      brand,
      preheader: "Tap to save your new alert choices. The link works for 30 minutes.",
      body: heading("Confirm your new alerts")
        + para("Someone asked to change the price alerts for this email address. If it was you, confirm within 30 minutes.")
        + `<p style="margin:0 0 18px">${button(confirmUrl, "Confirm my new alerts")}</p>`
        + para(`<span style="color:${C.muted};font-size:14px">Didn't ask for this? Ignore this email and nothing changes. Tip: <a href="${siteUrl(brand)}/account" style="color:${C.muted}">sign in with Google</a> to change alerts without confirmation emails.</span>`),
    }),
    text: [
      "Someone asked to change the price alerts for this email address.",
      `Confirm within 30 minutes: ${confirmUrl}`,
      "Didn't ask for this? Ignore this email and nothing changes.",
    ].join("\n\n"),
  };
}

export function confirmSignupEmail({ confirmUrl, follows, brand = "cheaper" }: { confirmUrl: string; follows: string[]; brand?: Brand }): EmailMessage {
  const what = follows.length ? follows.join(", ") : "every category";
  return {
    subject: `Confirm your ${brandName(brand)} price alerts`,
    html: layout({
      brand,
      preheader: "One tap to start getting real price-drop alerts.",
      body: heading("Confirm your email")
        + para(`Tap the button to start getting price-drop alerts for <strong>${esc(what)}</strong>. We email only on days a price you follow really drops.`)
        + `<p style="margin:0 0 18px">${button(confirmUrl, "Yes, send me alerts")}</p>`
        + para(`<span style="color:${C.muted};font-size:14px">Didn't sign up? Ignore this email: you won't hear from us again. The link works for 7 days.</span>`),
    }),
    text: [
      `Confirm your ${brandName(brand)} price alerts for ${what}.`,
      `Yes, send me alerts: ${confirmUrl}`,
      "Didn't sign up? Ignore this email: you won't hear from us again. The link works for 7 days.",
    ].join("\n\n"),
  };
}
