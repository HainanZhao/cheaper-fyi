import "./globals.css";
import type { ReactNode } from "react";
import Link from "next/link";
import { Instrument_Serif } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { AccountLink } from "./components/AccountControls";
import { activeHoliday } from "../lib/holidays";

export const metadata = {
  title: "cheaper.fyi — Singapore price tracker",
  description:
    "Compare Singapore retail prices and check price history for groceries, household essentials and more.",
};

const display = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
});

export const viewport = { themeColor: "#f7f3e9" };

export default function RootLayout({ children }: { children: ReactNode }) {
  // Pages are rebuilt at least daily, so the theme switches on and off within a day of the holiday dates.
  const holiday = activeHoliday();
  return (
    <html lang="en-SG" className={display.variable}>
      <body data-holiday={holiday?.id}>
        <header className="mast">
          <div className="wrap">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden>↓</span>
              <span>cheaper<span className="brand-domain">.fyi</span></span>
            </Link>
            <nav className="site-nav" aria-label="Main navigation">
              <Link href="/#deals">Price drops</Link>
              <Link href="/#baskets">Baskets</Link>
              <AccountLink />
              <Link href="/#alerts" className="nav-alerts">Get alerts <span aria-hidden>↗</span></Link>
            </nav>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer>
          <div className="wrap footer-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden>↓</span>
              <span>cheaper<span className="brand-domain">.fyi</span></span>
            </Link>
            <p>
              Prices come from retailer websites and can differ in store, so tap through to check
              before you buy. We only call it a deal when it’s the same product at the same shop, at
              a price you can get today. Expired promos and purchase-with-purchase offers don’t count.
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
