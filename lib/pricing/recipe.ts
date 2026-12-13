/**
 * Configurable readers ("recipes"): a shop page described as data, not code, so a
 * new retailer or a layout change can be injected into the database and tested
 * without a deploy. A recipe says where the name, price, stock and image live —
 * in the page's JSON-LD, an embedded JSON blob, a plain JSON endpoint, or the HTML.
 *
 * Nothing here executes code: selectors are JSON paths or CSS selectors, and the
 * only post-processing allowed is a single regular-expression capture.
 */
import { load } from "cheerio";
import { ExtractError, type Extracted } from "./extract";

export type RecipeSelector =
  | { json: string; regex?: string; negate?: boolean }
  | { css: string; attr?: string; regex?: string; negate?: boolean }
  | { text: string; negate?: boolean };

/** One call in a multi-step flow (e.g. ask for a guest token, then read the menu). */
export type RecipeStep = {
  /** Absolute https URL; may interpolate ${var} saved by earlier steps. The last step may omit it to use the source's pinned URL. */
  url?: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** POST body; objects are sent as JSON. May interpolate ${var}. */
  body?: string | Record<string, unknown>;
  /** Save values from this step's JSON into variables: { token: "result.token" }. */
  save?: Record<string, string>;
};

/** Optional HTTP request overrides: some shops only expose prices through an API call. */
export type RecipeRequest = {
  method?: "GET" | "POST";
  /** Absolute URL to call instead of the source's pinned URL. */
  url?: string;
  headers?: Record<string, string>;
  /** POST body; objects are sent as JSON. */
  body?: string | Record<string, unknown>;
  /** Ordered calls; the last one's response is parsed by `fields`. */
  chain?: RecipeStep[];
  /** Values available to ${var} in the chain before any step saves one. */
  vars?: Record<string, string>;
};

export type Recipe = {
  key: string;
  /** Hostnames this reader is trusted for, e.g. ["courts.com.sg"]. */
  hosts: string[];
  format: "html" | "json" | "json-ld" | "embedded-json";
  /** embedded-json: the id of the <script> whose text is the JSON payload. */
  scriptId?: string;
  /** JSON paths are evaluated from here; defaults to the whole document / "@graph". */
  root?: string;
  fields: {
    name: RecipeSelector;
    price: RecipeSelector;
    regularPrice?: RecipeSelector;
    currency?: RecipeSelector;
    available?: RecipeSelector;
    imageUrl?: RecipeSelector;
    promo?: RecipeSelector;
  };
  /** Text that means in stock when the availability field is a string, e.g. "add to cart". */
  availableText?: string;
  request?: RecipeRequest;
  note?: string;
};

const FORMATS: Recipe["format"][] = ["html", "json", "json-ld", "embedded-json"];
const KEY_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const HOST_RE = /^[a-z0-9.-]+$/i;

function isSelector(value: unknown): value is RecipeSelector {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  const kinds = ["json", "css", "text"].filter((k) => typeof s[k] === "string" && (s[k] as string).length > 0);
  if (kinds.length !== 1) return false;
  if (s.regex !== undefined && typeof s.regex !== "string") return false;
  if (s.attr !== undefined && typeof s.attr !== "string") return false;
  if (s.negate !== undefined && typeof s.negate !== "boolean") return false;
  return true;
}

/** Shape check for recipes arriving over the API before anything is stored. */
export function validateRecipe(input: unknown): { ok: true; recipe: Recipe } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "recipe must be an object" };
  const r = input as Record<string, unknown>;
  if (typeof r.key !== "string" || !KEY_RE.test(r.key)) return { ok: false, error: "key must be lowercase letters, digits and dashes" };
  if (!Array.isArray(r.hosts) || r.hosts.length === 0) return { ok: false, error: "hosts must list at least one hostname" };
  if (!r.hosts.every((h) => typeof h === "string" && HOST_RE.test(h))) return { ok: false, error: "hosts must be plain hostnames" };
  if (!FORMATS.includes(r.format as Recipe["format"])) return { ok: false, error: `format must be one of ${FORMATS.join(", ")}` };
  if ((r.format as string) === "embedded-json" && typeof r.scriptId !== "string") return { ok: false, error: "embedded-json recipes need scriptId" };
  if (r.root !== undefined && typeof r.root !== "string") return { ok: false, error: "root must be a JSON path string" };
  if (r.availableText !== undefined && typeof r.availableText !== "string") return { ok: false, error: "availableText must be a string" };
  if (r.request !== undefined) {
    const req = r.request as Record<string, unknown>;
    if (!req || typeof req !== "object") return { ok: false, error: "request must be an object" };
    if (req.method !== undefined && req.method !== "GET" && req.method !== "POST") return { ok: false, error: "request.method must be GET or POST" };
    if (req.url !== undefined) {
      if (typeof req.url !== "string" || !/^https:\/\//.test(req.url)) return { ok: false, error: "request.url must be an absolute https URL" };
    }
    if (req.headers !== undefined) {
      if (!req.headers || typeof req.headers !== "object" || Array.isArray(req.headers)) return { ok: false, error: "request.headers must be an object of strings" };
      if (!Object.values(req.headers as Record<string, unknown>).every((v) => typeof v === "string")) return { ok: false, error: "request.headers values must be strings" };
    }
    if (req.body !== undefined && typeof req.body !== "string" && (typeof req.body !== "object" || req.body === null || Array.isArray(req.body))) {
      return { ok: false, error: "request.body must be a string or a JSON object" };
    }
    if (req.vars !== undefined) {
      if (!req.vars || typeof req.vars !== "object" || Array.isArray(req.vars)) return { ok: false, error: "request.vars must be an object of strings" };
      if (!Object.values(req.vars as Record<string, unknown>).every((v) => typeof v === "string")) return { ok: false, error: "request.vars values must be strings" };
    }
    if (req.chain !== undefined) {
      if (!Array.isArray(req.chain) || req.chain.length === 0 || req.chain.length > 5) return { ok: false, error: "request.chain must list 1-5 steps" };
      for (const [i, step] of (req.chain as Record<string, unknown>[]).entries()) {
        if (!step || typeof step !== "object") return { ok: false, error: `request.chain[${i}] must be an object` };
        const isLast = i === (req.chain as unknown[]).length - 1;
        if (step.url === undefined && !isLast) return { ok: false, error: `request.chain[${i}].url is required unless it is the last step` };
        if (step.url !== undefined && (typeof step.url !== "string" || !/^https:\/\//.test(step.url))) return { ok: false, error: `request.chain[${i}].url must be an absolute https URL` };
        if (step.method !== undefined && step.method !== "GET" && step.method !== "POST") return { ok: false, error: `request.chain[${i}].method must be GET or POST` };
        if (step.headers !== undefined && (!step.headers || typeof step.headers !== "object" || Array.isArray(step.headers))) return { ok: false, error: `request.chain[${i}].headers must be an object` };
        if (step.save !== undefined && (!step.save || typeof step.save !== "object" || Array.isArray(step.save) || !Object.values(step.save as Record<string, unknown>).every((v) => typeof v === "string"))) {
          return { ok: false, error: `request.chain[${i}].save must map names to JSON paths` };
        }
      }
    }
  }
  if (!r.fields || typeof r.fields !== "object") return { ok: false, error: "fields is required" };
  const fields = r.fields as Record<string, unknown>;
  for (const f of ["name", "price"] as const) {
    if (!isSelector(fields[f])) return { ok: false, error: `fields.${f} must be exactly one of json/css/text` };
  }
  for (const f of ["regularPrice", "currency", "available", "imageUrl", "promo"]) {
    if (fields[f] !== undefined && !isSelector(fields[f])) return { ok: false, error: `fields.${f} must be exactly one of json/css/text` };
  }
  const recipe: Recipe = {
    key: r.key,
    hosts: (r.hosts as string[]).map((h) => h.toLowerCase().replace(/^www\./, "")),
    format: r.format as Recipe["format"],
    scriptId: r.scriptId as string | undefined,
    root: r.root as string | undefined,
    fields: fields as Recipe["fields"],
    availableText: r.availableText as string | undefined,
    request: r.request as RecipeRequest | undefined,
    note: typeof r.note === "string" ? r.note : undefined,
  };
  return { ok: true, recipe };
}

type JsonToken = string | number | { type: string };

/** `props.pageProps.product` or `[#Product].offers[0].price` */
function tokens(path: string): JsonToken[] {
  const out: JsonToken[] = [];
  const re = /([^.\[\]]+)|\[([^\]]*)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) {
    if (m[1] !== undefined) out.push(m[1]);
    else {
      const t = m[2].trim();
      if (/^\d+$/.test(t)) out.push(Number(t));
      else if (t.startsWith("#")) out.push({ type: t.slice(1) });
      else if (t === "*") out.push({ type: "" });
      else out.push(t);
    }
  }
  return out;
}

const typeOf = (v: unknown): string[] => {
  if (!v || typeof v !== "object") return [];
  const t = (v as Record<string, unknown>)["@type"] ?? (v as Record<string, unknown>).type;
  return Array.isArray(t) ? t.map(String) : typeof t === "string" ? [t] : [];
};

/** Walk a JSON path, mapping over arrays when a property is asked of them. */
export function readJsonPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const tok of tokens(path)) {
    if (cur === undefined || cur === null) return undefined;
    if (typeof tok === "number") {
      cur = Array.isArray(cur) ? cur[tok] : undefined;
    } else if (typeof tok === "string") {
      cur = Array.isArray(cur)
        ? cur.map((v) => (v && typeof v === "object" ? (v as Record<string, unknown>)[tok] : undefined))
        : typeof cur === "object" ? (cur as Record<string, unknown>)[tok] : undefined;
    } else {
      const list = Array.isArray(cur) ? cur : [cur];
      cur = tok.type
        ? list.find((v) => typeOf(v).includes(tok.type))
        : list.flatMap((v) => (Array.isArray(v) ? v : [v]));
    }
  }
  return cur;
}

/** First useful scalar in a value that may be a nested array. */
function firstValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = firstValue(v);
      if (found !== undefined && found !== null && found !== "") return found;
    }
    return undefined;
  }
  return value;
}

function applyRegex(text: string, regex?: string): string {
  if (!regex) return text.trim();
  let re: RegExp;
  try {
    re = new RegExp(regex);
  } catch {
    throw new ExtractError(`Recipe regex is invalid: ${regex}`, "extract_failed");
  }
  const m = text.match(re);
  if (!m) return "";
  return (m[1] ?? m[0]).trim();
}

function parsePrice(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  const text = String(raw ?? "").replace(/,/g, "").replace(/[^0-9.]/g, "");
  const n = Number.parseFloat(text);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseAvailable(raw: unknown, availableText?: string): boolean {
  if (typeof raw === "boolean") return raw;
  const text = String(raw ?? "").trim().toLowerCase();
  if (!text) return false;
  // schema.org values arrive as URLs: .../InStock, .../OutOfStock, .../PreOrder.
  const schema = text.match(/\/(in|outof|pre|backorder)stock$|\/(soldout|preorder)$/)?.[1];
  if (schema) return schema === "in";
  if (availableText) return text.includes(availableText.toLowerCase());
  return !/(out of stock|sold out|unavailable|notify me|coming soon|back in stock)/.test(text);
}

type Page = {
  raw: string;
  json?: unknown;
  $?: cheerio_root;
};

type cheerio_root = ReturnType<typeof load>;

function parsePage(recipe: Recipe, body: string, url: string): Page {
  if (recipe.format === "json") {
    try {
      return { raw: body, json: JSON.parse(body) };
    } catch {
      throw new ExtractError("Recipe expected JSON but the page was not JSON", "layout_changed");
    }
  }
  const $ = load(body);
  if (recipe.format === "html") return { raw: body, $ };
  if (recipe.format === "embedded-json") {
    const text = $(`script#${recipe.scriptId}`).text() || $(`script[id="${recipe.scriptId}"]`).text();
    if (!text) throw new ExtractError(`No <script id="${recipe.scriptId}"> payload on the page`, "layout_changed");
    try {
      return { raw: body, $, json: JSON.parse(text) };
    } catch {
      throw new ExtractError(`<script id="${recipe.scriptId}"> is not JSON`, "layout_changed");
    }
  }
  // json-ld: every block on the page, flattened under @graph.
  const docs: unknown[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      docs.push(JSON.parse($(el).text()));
    } catch {
      /* A bad block shouldn't hide a good one. */
    }
  });
  const graph = docs.flatMap((d) => {
    const g = readJsonPath(d, "@graph");
    return Array.isArray(g) ? g : [d];
  });
  if (graph.length === 0) throw new ExtractError("No JSON-LD product data on the page", "layout_changed");
  return { raw: body, $, json: { "@graph": graph } };
}

function select(recipe: Recipe, page: Page, selector: RecipeSelector): unknown {
  if ("text" in selector) return selector.text;
  if ("json" in selector) {
    const base = recipe.format === "json" || recipe.format === "json-ld" || recipe.format === "embedded-json"
      ? readJsonPath(page.json, recipe.root || (recipe.format === "json-ld" ? "@graph" : ""))
      : undefined;
    if (base === undefined) return undefined;
    let value = firstValue(readJsonPath(base, selector.json));
    // JSON-LD images are often ImageObject nodes; their URL is the useful part.
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      value = obj.url ?? obj.contentUrl ?? obj.contentURL;
      if (typeof value === "object") return undefined;
    }
    if (typeof value === "boolean") return value;
    return value === undefined || value === null ? undefined : String(value);
  }
  if (!page.$) return undefined;
  const el = page.$(selector.css).first();
  if (el.length === 0) return undefined;
  const attr = selector.attr ?? "text";
  const value = attr === "text" ? el.text() : el.attr(attr);
  return value === undefined ? undefined : String(value);
}

/** Turn a fetched page into the same shape the built-in readers produce. */
export function extractWithRecipe(recipe: Recipe, body: string, url: string): Extracted {
  const page = parsePage(recipe, body, url);
  const string = (field: keyof Recipe["fields"]): string | undefined => {
    const sel = recipe.fields[field];
    if (!sel) return undefined;
    const value = select(recipe, page, sel);
    if (value === undefined) return undefined;
    const text = applyRegex(String(value), "regex" in sel ? sel.regex : undefined);
    return text || undefined;
  };

  const name = string("name");
  if (!name) throw new ExtractError("Recipe found no product name — the page layout changed", "layout_changed");

  const priceRaw = recipe.fields.price ? select(recipe, page, recipe.fields.price) : undefined;
  const price = parsePrice(priceRaw);
  if (price === null) throw new ExtractError("Recipe found no usable price — the page layout changed", "layout_changed");

  const regularPrice = parsePrice(recipe.fields.regularPrice ? select(recipe, page, recipe.fields.regularPrice) : undefined) ?? undefined;
  const currencyRaw = string("currency");
  const currency = (currencyRaw ?? "SGD").replace(/^S\$$/, "SGD").toUpperCase();
  const availableSel = recipe.fields.available;
  let availableRaw = availableSel ? select(recipe, page, availableSel) : undefined;
  if (availableSel && "negate" in availableSel && availableSel.negate && typeof availableRaw === "boolean") availableRaw = !availableRaw;
  const available = availableSel ? parseAvailable(availableRaw, recipe.availableText) : true;

  const imageRaw = string("imageUrl");
  let imageUrl: string | undefined;
  if (imageRaw) {
    try {
      imageUrl = new URL(imageRaw, url).toString();
    } catch {
      imageUrl = undefined;
    }
  }

  return {
    name,
    price,
    regularPrice: regularPrice && regularPrice > price ? regularPrice : undefined,
    currency,
    available,
    method: "recipe",
    imageUrl,
    promo: string("promo"),
  };
}


export type RecipeFetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ text: string; url: string }>;

const interpolate = (text: string, vars: Record<string, string>) => text.replace(/\$\{([A-Za-z0-9_]+)\}/g, (_, name: string) => vars[name] ?? "");

/**
 * Runs a recipe's request config (single call or chain) and returns the last
 * response. `doFetch` supplies the actual transport so the scan can keep its
 * per-host rate limit and host checks while the API test stays plain.
 */
export async function runRecipeRequest(recipe: Recipe, url: string, ua: string, doFetch: RecipeFetch): Promise<{ text: string; url: string }> {
  const req = recipe.request;
  const baseHeaders: Record<string, string> = {
    "User-Agent": ua,
    Accept: recipe.format === "json" ? "application/json" : "text/html",
    "Accept-Language": "en-SG,en;q=0.9",
  };

  if (!req?.chain?.length) {
    const target = req?.url ?? url;
    const headers = { ...baseHeaders, ...(req?.headers ?? {}) };
    let body: string | undefined;
    if (req?.body !== undefined) {
      body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      headers["Content-Type"] ??= "application/json";
    }
    return doFetch(target, { method: req?.method ?? (body ? "POST" : "GET"), headers, body });
  }

  const vars: Record<string, string> = { ...(req.vars ?? {}) };
  let last: { text: string; url: string } | undefined;
  for (const step of req.chain) {
    const headers = { ...baseHeaders, ...mapStrings(step.headers ?? {}, (v) => interpolate(v, vars)) };
    let body: string | undefined;
    if (step.body !== undefined) {
      body = interpolate(typeof step.body === "string" ? step.body : JSON.stringify(step.body), vars);
      headers["Content-Type"] ??= "application/json";
    }
    const target = step.url ? interpolate(step.url, vars) : url;
    last = await doFetch(target, { method: step.method ?? (body ? "POST" : "GET"), headers, body });
    if (step.save) {
      let json: unknown;
      try {
        json = JSON.parse(last.text);
      } catch {
        json = undefined;
      }
      for (const [name, path] of Object.entries(step.save)) {
        const value = firstValue(readJsonPath(json, path));
        if (value !== undefined && value !== null && value !== "") vars[name] = String(value);
      }
    }
  }
  return last!;
}

const mapStrings = (src: Record<string, string>, fn: (v: string) => string) =>
  Object.fromEntries(Object.entries(src).map(([k, v]) => [k, fn(v)]));

/** Applies a recipe's request config and returns the body text to parse. */
export async function fetchRecipeBody(recipe: Recipe, url: string, ua: string): Promise<{ text: string; url: string }> {
  return runRecipeRequest(recipe, url, ua, async (target, init) => {
    const res = await fetch(target, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (res.status === 403 || res.status === 429) throw new ExtractError(`Shop blocked the request (HTTP ${res.status})`, "blocked");
    if (res.status === 404 || res.status === 410) throw new ExtractError(`Page is gone (HTTP ${res.status})`, "not_found");
    if (!res.ok) throw new ExtractError(`HTTP ${res.status}`, "http_error");
    return { text: await res.text(), url: res.url };
  });
}
