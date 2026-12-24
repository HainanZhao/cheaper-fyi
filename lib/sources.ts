// Retailers' own domains. A source link only counts as "at the shop" when its host is on this list.
const OFFICIAL: [RegExp, string[]][] = [
  [/fairprice/i, ["fairprice.com.sg", "fairpricegroup.com.sg"]],
  [/giant/i, ["giant.sg"]],
  [/sheng siong/i, ["shengsiong.com.sg"]],
  [/starhub/i, ["starhub.com"]],
  [/gain ?city/i, ["gaincity.com"]],
  [/^best denki$/i, ["bestdenki.com.sg"]],
  [/mega discount/i, ["megadiscountstore.com.sg"]],
  [/pin shih/i, ["pinshihcoffee.com"]],
  [/true dental/i, ["truedentalstudio.com"]],
  [/puma/i, ["puma.com"]],
  [/activesg/i, ["activesgcircle.gov.sg", "activesg.gov.sg"]],
  [/lifesg/i, ["life.gov.sg"]],
  [/viimart/i, ["viimart.com"]],
  [/watsons/i, ["watsons.com.sg"]],
  [/hdb/i, ["hdb.gov.sg"]],
  [/simplygo/i, ["simplygo.com.sg", "transitlink.com.sg"]],
  [/resorts world sentosa/i, ["rwsentosa.com"]],
  [/ikea/i, ["ikea.com"]],
  [/samsung/i, ["samsung.com"]],
  [/temu/i, ["temu.com"]],
  [/amazon singapore/i, ["amazon.sg"]],
  [/^nike(?: singapore)?$/i, ["nike.com"]],
  [/^each-a-cup$/i, ["each-a-cup.com"]],
  [/^koi thé$/i, ["koithe.com"]],
  [/^playmade$/i, ["playmade.com"]],
  [/^decathlon(?: singapore)?$/i, ["decathlon.sg"]],
  [/^lazada$/i, ["lazada.sg"]],
  [/^yue hwa$/i, ["yuehwa.com.sg"]],
];

export type Source = { url: string; host: string; official: boolean };

export function describeSource(retailer: string | null | undefined, url: string | null | undefined): Source | null {
  if (!url) return null;
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
  const domains = OFFICIAL.find(([re]) => re.test(retailer ?? ""))?.[1] ?? [];
  const official = domains.some((d) => host === d || host.endsWith(`.${d}`));
  return { url, host, official };
}
