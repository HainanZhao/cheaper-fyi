import { expect, it } from "vitest";
import { extractBestDenki } from "../lib/pricing/extract";

const page = `
  <meta property="og:type" content="product" />
  <meta property="og:title" content="ACER&#x20;LAPTOP&#x20;AL14-32P-C5BX" />
  <meta property="og:image" content="https://cdn.bestdenki.com.sg/laptop.jpg" />
  <meta property="product:price:amount" content="569" />
  <meta property="product:price:currency" content="SGD" />
  <div class="stock available" title="Availability">Availability:<span>In stock</span></div>
  <span id="product-price-66461" data-price-amount="569" data-price-type="finalPrice"></span>
  <form data-product-sku="2919071" action="https://www.bestdenki.com.sg/checkout/cart/add/product/66461/" id="product_addtocart_form">
    <button type="submit" id="product-addtocart-button">Add To Cart</button>
  </form>
  <span itemprop="sku">2919071</span>
`;

it("reads the exact online offer with its SGD price and photo", () => {
  expect(extractBestDenki(page, "2919071")).toMatchObject({
    name: "ACER LAPTOP AL14-32P-C5BX", price: 569, currency: "SGD", available: true,
    imageUrl: "https://cdn.bestdenki.com.sg/laptop.jpg",
  });
});

it("rejects mismatched SKUs, missing online stock and conflicting prices", () => {
  expect(() => extractBestDenki(page, "2919072")).toThrow("SKU");
  expect(() => extractBestDenki(page.replace("In stock", "Out of stock"), "2919071")).toThrow("stock");
  expect(() => extractBestDenki(page.replace('type="submit"', 'type="submit" disabled'), "2919071")).toThrow("stock");
  expect(() => extractBestDenki(page.replace('data-price-amount="569"', 'data-price-amount="599"'), "2919071")).toThrow("price fields");
});
