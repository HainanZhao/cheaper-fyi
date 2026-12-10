import { expect, it } from "vitest";
import { extractNikeProduct, nikeShipsInStock } from "../lib/pricing/extract";

const expected = { styleColor: "HJ9198-110", size: "9" };
const gtin = "00198729507594";
const product = {
  styleColor: expected.styleColor,
  statusModifier: "BUYABLE_BUY",
  isMemberProduct: false,
  isRestrictedAccess: false,
  colorDescription: "White/Racer Blue/Black",
  productInfo: { fullTitle: "Nike Revolution 8 Men's Road Running Shoes" },
  prices: { currentPrice: 89, currency: "SGD" },
  sizes: [{ label: "9", localizedLabelPrefix: "US", status: "ACTIVE", gtins: [{ gtin }] }],
};

function page(selectedProduct = product) {
  const data = { props: { pageProps: { marketPlace: "SG", locale: { merchGroup: "XA" }, selectedProduct } } };
  const variant = {
    "@type": "Product", mpn: expected.styleColor, gtin, size: "9",
    image: "https://static.nike.com/product.png",
    offers: { "@type": "Offer", price: 89, priceCurrency: "SGD" },
  };
  return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>
    <script type="application/ld+json">${JSON.stringify({ "@type": "ProductGroup", hasVariant: [variant] })}</script>`;
}

const inStock = {
  styleColor: expected.styleColor, gtin, method: "SHIP", level: "LOW", available: true,
  locationId: { id: "XA", type: "merchGroup" },
};

it("reads and cross-checks the price for the pinned Nike style and US size", () => {
  expect(extractNikeProduct(page(), expected)).toMatchObject({
    price: 89, currency: "SGD", method: "nike", gtin,
    name: "Nike Revolution 8 Men's Road Running Shoes - White/Racer Blue/Black - US 9",
    imageUrl: "https://static.nike.com/product.png",
  });
});

it("rejects a different size, a price mismatch, and member offers", () => {
  expect(() => extractNikeProduct(page(), { ...expected, size: "9.5" })).toThrow("GTIN");
  expect(() => extractNikeProduct(page({ ...product, prices: { ...product.prices, currentPrice: 99 } }), expected)).toThrow("disagrees");
  expect(() => extractNikeProduct(page({ ...product, isMemberProduct: true }), expected)).toThrow("membership");
});

it("confirms delivery stock for the exact Nike GTIN and marketplace", () => {
  const available = (...objects: unknown[]) => nikeShipsInStock(JSON.stringify({ objects }), expected.styleColor, gtin);
  expect(available(inStock)).toBe(true);
  expect(available({ ...inStock, gtin: "00198729508447" })).toBe(false);
  expect(available({ ...inStock, locationId: { id: "US", type: "merchGroup" } })).toBe(false);
  expect(available({ ...inStock, method: "PICKUP" })).toBe(false);
  expect(available({ ...inStock, available: false, level: "OOS" })).toBe(false);
});
