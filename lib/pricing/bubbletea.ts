import { createHash } from "node:crypto";
import { load } from "cheerio";
import menus from "../../data/picture-menus.json";
import { ExtractError, type Extracted } from "./extract";

type Variation = {
  attributes?: Record<string, string>; display_price?: number; display_regular_price?: number;
  is_in_stock?: boolean; is_purchasable?: boolean; image?: { url?: string };
};

/** One cup size from an Each-a-Cup product page, which lists every size and price. */
export function extractEachACup(html: string, size: string): Extracted {
  const $ = load(html);
  const name = $("h1.product_title, h1").first().text().trim();
  let variations: Variation[];
  try {
    variations = JSON.parse($("form.variations_form").first().attr("data-product_variations") ?? "");
  } catch {
    throw new ExtractError("Each-a-Cup sizes and prices are missing", "layout_changed");
  }
  const cup = Array.isArray(variations) ? variations.filter(v => v.attributes?.attribute_pa_size === size) : [];
  if (!name || cup.length !== 1) throw new ExtractError(`Each-a-Cup has no single "${size}" price`, "layout_changed");
  const { display_price: price, display_regular_price: regular, is_in_stock, is_purchasable, image } = cup[0];
  if (typeof price !== "number" || !(price > 0)) throw new ExtractError("Each-a-Cup price is missing", "layout_changed");
  if (!/\bSGD\b/.test($(".price").first().text())) throw new ExtractError("Each-a-Cup price is not explicitly in SGD", "wrong_currency");
  return {
    name, price, regularPrice: regular && regular > price ? regular : undefined, currency: "SGD",
    available: is_in_stock === true && is_purchasable === true, method: "each-a-cup", imageUrl: image?.url || undefined,
  };
}

type PictureMenu = { page: string; after?: string; image: string; sha256: string };
export type MenuId = Exclude<keyof typeof menus, "_readme">;
export const pictureMenu = (id: MenuId): PictureMenu => menus[id];

/** The menu page must still link the picture whose prices were read by hand. */
export function confirmMenuLink(html: string, menu: PictureMenu) {
  const start = menu.after ? html.indexOf(menu.after) : 0;
  if (start < 0) throw new ExtractError("The shop's menu page layout changed", "layout_changed");
  const file = new URL(menu.image).pathname.split("/").pop()!;
  // With several countries on one page, the first picture after the heading is ours.
  const found = menu.after
    ? html.slice(start).match(/href="([^"]+\.(?:png|jpe?g|webp))"/i)?.[1].endsWith(`/${file}`)
    : html.includes(file);
  if (!found) throw new ExtractError("The shop published a new menu picture. Read its prices and update data/picture-menus.json", "layout_changed");
}

export function confirmMenuPicture(bytes: Uint8Array, menu: PictureMenu) {
  if (createHash("sha256").update(bytes).digest("hex") !== menu.sha256) {
    throw new ExtractError("The shop's menu picture changed. Read its prices and update data/picture-menus.json", "layout_changed");
  }
}
