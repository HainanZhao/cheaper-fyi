import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import sourcesFile from "../data/sources.json";
import { getItems } from "../lib/data";
import { isPublicProduct } from "../lib/catalog-photos";
import { confirmMenuLink, confirmMenuPicture, extractEachACup } from "../lib/pricing/bubbletea";
import { tagsFor } from "../lib/tags";

const variations = [
  { attributes: { attribute_pa_size: "medium" }, display_price: 4, display_regular_price: 4, is_in_stock: true, is_purchasable: true, image: { url: "https://www.each-a-cup.com/tea.jpg" } },
  { attributes: { attribute_pa_size: "large" }, display_price: 5.2, display_regular_price: 6, is_in_stock: false, is_purchasable: true },
];
const page = (list: unknown, currency = "SGD") =>
  `<h1>Brown Sugar Pearl Milk Tea</h1><p class="price">${currency} 4.00 – ${currency} 8.00</p>
   <form class="variations_form" data-product_variations="${JSON.stringify(list).replaceAll('"', "&quot;")}"></form>`;

it("reads one Each-a-Cup size, not the page's price range", () => {
  expect(extractEachACup(page(variations), "medium")).toMatchObject({ name: "Brown Sugar Pearl Milk Tea", price: 4, currency: "SGD", available: true });
  expect(extractEachACup(page(variations), "large")).toMatchObject({ price: 5.2, regularPrice: 6, available: false });
  expect(() => extractEachACup(page(variations), "extra-large")).toThrow("extra-large");
  expect(() => extractEachACup(page(variations, "MYR"), "medium")).toThrow("SGD");
  expect(() => extractEachACup("<h1>Tea</h1>", "medium")).toThrow("missing");
});

it("stops confirming prices when a shop changes its picture menu", () => {
  const bytes = Buffer.from("menu");
  const menu = { page: "https://koithe.com/en/menu.php", after: "SINGAPORE", image: "https://koithe.com/upload_file/menu/menu_803.png", sha256: createHash("sha256").update(bytes).digest("hex") };
  const links = (sg: string, cn: string) => `SINGAPORE <a href="../upload_file/menu/${sg}">KOI</a> CHINA <a href="../upload_file/menu/${cn}">KOI</a>`;
  expect(() => confirmMenuLink(links("menu_803.png", "menu_1.png"), menu)).not.toThrow();
  expect(() => confirmMenuLink(links("menu_900.png", "menu_803.png"), menu)).toThrow("new menu picture");
  expect(() => confirmMenuPicture(bytes, menu)).not.toThrow();
  expect(() => confirmMenuPicture(Buffer.from("new menu"), menu)).toThrow("picture changed");
});

it("lists every bubble tea with a photo, its own tag and a price matching its source", () => {
  const drinks = getItems().filter(item => item.category === "Bubble tea");
  expect(drinks.length).toBeGreaterThan(100);
  const sources = new Map((sourcesFile.sources as { itemId: number; pictureMenu?: { price: number } }[]).map(source => [source.itemId, source]));
  for (const item of drinks) {
    expect(isPublicProduct(item), item.name).toBe(true);
    expect(tagsFor(item)).toEqual(["bubbletea"]);
    const menu = sources.get(item.id)!.pictureMenu;
    if (menu) expect(item.latest?.price).toBe(menu.price);
  }
});
