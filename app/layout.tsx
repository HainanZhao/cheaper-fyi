import "./globals.css";
import type { ReactNode } from "react";
import Link from "next/link";
import { Nunito } from "next/font/google";

const body = Nunito({ subsets: ["latin"], weight: ["400", "600", "700", "800", "900"], variable: "--font-body" });

export const metadata = {
  title: "cheaper.fyi — Singapore price tracker",
  description:
    "Daily prices for 50 everyday Singapore items, grouped Core / Durables / Optional. Major drops only count for the same model at the same retailer at a current price.",
};

export const viewport = { themeColor: "#f6f3fb" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body>
        <header className="mast">
          <div className="wrap">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden>$</span>
              cheaper<span>.fyi</span>
            </Link>
            <span className="mast-note">Singapore prices, checked every morning</span>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer>
          <div className="wrap">
            <p>
              Prices come from retailer websites and can differ in store, so tap through to check
              before you buy. We only call it a deal when it’s the same product at the same shop, at
              a price you can get today. Expired promos and purchase-with-purchase offers don’t count.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
