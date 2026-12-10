import { afterEach, expect, it, vi } from "vitest";
import { downloadProductImage, productImageUrl } from "../lib/pricing/images";
import { extractJsonLd } from "../lib/pricing/extract";

const temuPage = "https://www.temu.com/sg/item-g-123.html";
const picture = "https://img.kwcdn.com/product/fixture.jpg";
const offer = { "@type": "Offer", price: "25.13", priceCurrency: "SGD", availability: "https://schema.org/InStock" };

function jsonLd(offers: typeof offer) {
  return `<script type="application/ld+json">${JSON.stringify({
    "@type": "Product",
    name: "Exercise mat",
    image: [{ "@type": "ImageObject", contentURL: picture }],
    offers,
  })}</script>`;
}

afterEach(() => vi.unstubAllGlobals());

it("reads a confirmed SGD offer and its product photo", () => {
  expect(extractJsonLd(jsonLd(offer), undefined, {})).toMatchObject({ price: 25.13, imageUrl: picture, available: true });
});

it.each([
  { availability: "" },
  { availability: "https://schema.org/OutOfStock" },
  { priceCurrency: "USD" },
  { "@type": "AggregateOffer" },
  { eligibleQuantity: { minValue: 2 } },
])("rejects an unconfirmed or conditional offer (%j)", (override) => {
  expect(() => extractJsonLd(jsonLd({ ...offer, ...override }), undefined, {})).toThrow();
});

it("limits downloads to approved media hosts for the product page", () => {
  expect(productImageUrl(temuPage, "//img.kwcdn.com/product/fixture.jpg")).toBe(picture);
  expect(productImageUrl(temuPage, "https://img.kwcdn.com.example.com/p.jpg")).toBeNull();
  expect(productImageUrl(temuPage, "http://img.kwcdn.com/p.jpg")).toBeNull();
  expect(productImageUrl(temuPage, "https://static.nike.com/p.jpg")).toBeNull();
});

it("hashes a supported image and rejects disguised HTML", async () => {
  const data = new Uint8Array([0xff, 0xd8, 0xff, 0xdb]);
  const fetchImage = vi.fn()
    .mockResolvedValueOnce(new Response(data, { headers: { "Content-Type": "image/jpeg" } }))
    .mockResolvedValueOnce(new Response("<html>blocked</html>", { headers: { "Content-Type": "image/jpeg" } }));
  vi.stubGlobal("fetch", fetchImage);
  await expect(downloadProductImage(picture)).resolves.toMatchObject({ hash: expect.stringMatching(/^[a-f0-9]{64}$/), type: "image/jpeg" });
  expect(fetchImage).toHaveBeenCalledWith(picture, expect.objectContaining({ redirect: "error" }));
  await expect(downloadProductImage(picture)).rejects.toThrow("Image data does not match");
});

it("stops a streamed image that exceeds the size limit", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1));
      controller.close();
    },
  }), { headers: { "Content-Type": "image/jpeg" } })));
  await expect(downloadProductImage(picture)).rejects.toThrow("Image exceeds");
});
