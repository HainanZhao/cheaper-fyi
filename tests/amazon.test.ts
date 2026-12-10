import { expect, it } from "vitest";
import { extractAmazon } from "../lib/pricing/amazon";

const expected = { asin: "B07B447192", merchantId: "AYH85219XLWXU" };
const page = `
  <span id="productTitle">HP Premium Copier Paper CHP 850</span>
  <div id="corePrice_feature_div"><span class="apex-pricetopay-value"><span class="a-offscreen">S$45.57</span></span></div>
  <img id="landingImage" src="https://m.media-amazon.com/images/I/paper.jpg">
  <div id="qualifiedBuybox"><form id="addToCart">
    <input name="items[0.base][asin]" value="${expected.asin}">
    <input name="merchantID" value="${expected.merchantId}">
    <input name="items[0.base][customerVisiblePrice][amount]" value="45.57">
    <input name="items[0.base][customerVisiblePrice][currencyCode]" value="SGD">
    <input name="isMerchantExclusive" value="0">
    <input name="isAddon" value="0">
    <input name="usePrimeHandler" value="0">
    <div id="availability"><span class="primary-availability-message">Only 3 left in stock.</span></div>
    <input id="add-to-cart-button" type="submit">
  </form></div>`;

it("reads the single public Amazon offer for the pinned product and seller", () => {
  expect(extractAmazon(page, expected)).toMatchObject({ price: 45.57, currency: "SGD", method: "amazon", imageUrl: expect.stringContaining("paper.jpg") });
});

it.each([
  [expected.merchantId, "different-seller"],
  ["SGD", "USD"],
  ["S$45.57", "S$40.00"],
  ['id="add-to-cart-button"', 'id="add-to-cart-button" disabled'],
  ['name="isMerchantExclusive" value="0"', 'name="isMerchantExclusive" value="1"'],
])("rejects a changed or unavailable buy box (%s)", (oldText, newText) => {
  expect(() => extractAmazon(page.replace(oldText, newText), expected)).toThrow();
});
