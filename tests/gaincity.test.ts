import { expect, it } from "vitest";
import { extractGainCity } from "../lib/pricing/gaincity";

const image = "https://www.gaincity.com/media/catalog/product/cache/item/efw_7801y_front_1.png";
const page = `
  <meta property="og:title" content="Europace&#x20;Front Load Washer EFW7801Y">
  <meta content="${image}" property="og:image">
  <meta property="product:price:amount" content="559">
  <meta property="product:price:currency" content="SGD">
  <div class="value" itemprop="sku"> T0185906 </div>
  <meta itemprop="priceCurrency" content="SGD">
  <link itemprop="availability" href="https://schema.org/InStock">
  <span data-price-amount="559" data-price-type="finalPrice"><span>SGD559.00</span></span>
  <div>Member's extra $40 off</div>
`;

it("reads the exact Gain City SKU, public price and catalog photo", () => {
  expect(extractGainCity(page, "T0185906")).toMatchObject({
    price: 559, currency: "SGD", available: true,
    name: "Europace Front Load Washer EFW7801Y", imageUrl: image,
  });
});
it("rejects a different SKU and inconsistent price fields", () => {
  expect(() => extractGainCity(page, "WRONG")).toThrow("SKU");
  expect(() => extractGainCity(page.replace('data-price-amount="559"', 'data-price-amount="519"'), "T0185906")).toThrow("disagree");
});
it("ignores promo images and marks unavailable stock", () => {
  expect(extractGainCity(page.replace(image, "https://www.gaincity.com/media/promotions/sale.png"), "T0185906").imageUrl).toBeUndefined();
  expect(extractGainCity(page.replace("InStock", "OutOfStock"), "T0185906").available).toBe(false);
});
