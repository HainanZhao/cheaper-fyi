import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "cheaper.fyi — Singapore price tracker",
  description:
    "Daily prices for 50 everyday Singapore items, grouped Core / Durables / Optional. Major drops only count for the same model at the same retailer at a current price.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <main>{children}</main>
        <footer>
          <main style={{ paddingTop: 0 }}>
            Prices are web observations, not live store prices — always check the source link before
            buying. A drop only counts for the same model at the same retailer at a current price;
            expired promos and purchase-with-purchase prices do not count.
          </main>
        </footer>
      </body>
    </html>
  );
}
