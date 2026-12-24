import "./globals.css";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import { SITE_DESCRIPTION, SITE_NAME, absoluteUrl } from "../lib/seo";
import { siteUrl } from "../lib/brand";
import Link from "next/link";
import { Brand, BRAND_SCRIPT } from "./components/BrandMark";
import { BrandTitle } from "./components/BrandDomain";
import LanguageSwitch from "./components/LanguageSwitch";
import { Baloo_2, Figtree } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { AccountLink } from "./components/AccountControls";
import { activeHoliday } from "../lib/holidays";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: "cheaper.fyi — Singapore price tracker",
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "Singapore prices", "price tracker Singapore", "grocery prices Singapore", "price history",
    "price drops", "FairPrice price list", "supermarket comparison Singapore", "cheaper.fyi",
  ],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_SG",
    url: siteUrl(),
    title: "cheaper.fyi — Singapore price tracker",
    description: SITE_DESCRIPTION,
    images: [{ url: absoluteUrl("/og.png"), width: 1200, height: 630, alt: "cheaper.fyi — Singapore price tracker" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "cheaper.fyi — Singapore price tracker",
    description: SITE_DESCRIPTION,
    images: [absoluteUrl("/og.png")],
  },
  robots: { index: true, follow: true },
};

const display = Baloo_2({ subsets: ["latin"], variable: "--font-display" });
const text = Figtree({ subsets: ["latin"], variable: "--font-text" });

export const viewport = { themeColor: "#ffc93c" };

export default function RootLayout({ children }: { children: ReactNode }) {
  // Pages are rebuilt at least daily, so the theme switches on and off within a day of the holiday dates.
  const holiday = activeHoliday();
  return (
    <html lang="en-SG" className={`${display.variable} ${text.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: BRAND_SCRIPT }} /></head>
      <body data-holiday={holiday?.id}>
        <BrandTitle />
        <a className="skip-link" href="#main-content">Skip to main content</a>
        <header className="mast">
          <div className="wrap">
            <Link href="/" className="brand">
              <Brand />
            </Link>
            <nav className="site-nav" aria-label="Main navigation">
              <Link href="/#deals">Price drops</Link>
              <Link href="/#reversals">Price reversals</Link>
              <Link href="/#baskets">Baskets</Link>
              <LanguageSwitch />
              <AccountLink />
              <Link href="/#alerts" className="nav-alerts"><svg width="17" height="17" aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 3q7 0 7 9l2 5H3l2-5q0-9 7-9M9 20q3 4 6 0"/></svg> Get alerts</Link>
            </nav>
          </div>
        </header>
        <main className="wrap" id="main-content">{children}</main>
        <footer>
          <div className="wrap footer-inner">
            <Link href="/" className="brand">
              <Brand />
            </Link>
            <p>
              Prices come from retailer websites and can differ in store, so check the current price
              and availability before you buy. Drops compare the same product at the same shop with
              its 30-day high, adjusted for brief spikes. Shop promos repeat the retailer’s claim. Expired and conditional offers don’t count as drops.
            </p>
          </div>
        </footer>
        {process.env.VERCEL === "1" && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </body>
    </html>
  );
}
