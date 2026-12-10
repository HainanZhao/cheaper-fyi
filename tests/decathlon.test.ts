import { expect, it } from "vitest";
import { decathlonDeliveryRequest, decathlonShipsInStock, extractDecathlonProduct } from "../lib/pricing/extract";

const expected = { modelId: "8975459", skuId: "pinned-sku", optionId: "5712303" };
const item = {
  ...expected, name: "Comfy, Grippy Fitness Mat - Black", originId: "dkt-fulfiller-sg",
  desactivated: false, currency: "SGD", currentPrice: 6.9, priceId: expected.optionId,
  images: [{ url: "https://contents.mediadecathlon.com/photo.jpg" }],
};
function page(offer = item) {
  const product = {
    modelId: expected.modelId, partnerName: "DECATHLON", partnerCountry: "SG",
    price: { currency: "SGD", value: 6.9 }, items: [offer],
  };
  return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { product } } })}</script>`;
}
const option = {
  option_id: expected.optionId, condition: "NEW", discontinued: false, offer_type: "SALE",
  quantity: 5, prices: [{ price_id: expected.optionId }],
};
const inStock = { fulfiller_id: "dkt-fulfiller-sg", fulfillment_types: ["USER_DELIVERY"], options: [option] };
const available = (offer = inStock, skuId = expected.skuId) =>
  decathlonShipsInStock(JSON.stringify([{ sku_id: skuId, availabilities: [offer] }]), expected, expected.optionId);

it("reads a pinned Decathlon SKU and offer with an SGD price and image", () => {
  expect(extractDecathlonProduct(page(), expected)).toMatchObject({
    price: 6.9, currency: "SGD", priceId: expected.optionId, imageUrl: expect.stringContaining("/photo.jpg"),
  });
  expect(decathlonDeliveryRequest(expected)).toMatchObject({
    fulfillment_types: ["USER_DELIVERY"], location_context: { country: "SG", postal_code: "397799" },
  });
});

it("rejects other variants, conflicting prices, and inactive Decathlon products", () => {
  expect(() => extractDecathlonProduct(page({ ...item, optionId: "other" }), expected)).toThrow("offer");
  expect(() => extractDecathlonProduct(page({ ...item, currentPrice: 7.9 }), expected)).toThrow("disagrees");
  expect(() => extractDecathlonProduct(page({ ...item, desactivated: true }), expected)).toThrow("not active");
});

it("requires delivery stock for the same new Decathlon SKU and offer", () => {
  expect(available()).toBe(true);
  expect(available(inStock, "different-sku")).toBe(false);
  expect(available({ ...inStock, fulfillment_types: ["STORE_PICKUP"] })).toBe(false);
  expect(available({ ...inStock, options: [{ ...option, condition: "USED" }] })).toBe(false);
  expect(available({ ...inStock, options: [{ ...option, quantity: 0 }] })).toBe(false);
  expect(available({ ...inStock, options: [{ ...option, prices: [{ price_id: "different-price" }] }] })).toBe(false);
});
