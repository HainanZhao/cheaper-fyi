import type { Group } from "./data";
import type { SearchHit } from "./search";

export type Listing = SearchHit & { group: Group; popularity?: number };
type Entry = { popularity: number; hit: SearchHit; name: string; noun: string; text: string };
type Result = { hits: SearchHit[]; total: number };

const MAX_CACHED_PAGES = 256;
const compareName = (a: SearchHit, b: SearchHit) => a.name.localeCompare(b.name, "en-SG") || a.id - b.id;
// "Basmati Rice 5kg - Value Pack" is about rice; "Rice Wine" is about wine. Drop the
// variant and pack size so the last words left say what the product is.
const VARIANT = /\s+[-–]\s.*|\s*[(,].*/;
const PACK_SIZE = /(?:\s+(?:\d\S*|x|kg|g|ml|l|s|pcs?|packs?|per|tray|of|jumbo))+$/;
const productNoun = (name: string) => name.replace(VARIANT, "").replace(PACK_SIZE, "");
const escapeRegex = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Inverted lists hold positions in the most-popular-first catalogue.
 * Index prefixes AND infixes so "ilk" finds "milk". Short queries need
 * unigrams and bigrams too. Each record appears at most once per list. */
export class SearchIndex {
  private readonly entries: Entry[] = [];
  private readonly postings = new Map<string, number[]>();
  private readonly groups: Record<Group, SearchHit[]> = { core: [], durables: [], optional: [] };
  private readonly pages = new Map<string, Result>();

  constructor(listings: Listing[]) {
    const ranked = listings.toSorted((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || compareName(a, b));
    for (const { group, popularity = 0, ...hit } of ranked) {
      this.groups[group].push(hit);
      this.entries.push({
        popularity, hit, name: hit.name.toLowerCase(), noun: productNoun(hit.name.toLowerCase()),
        text: `${hit.name} ${hit.category} ${hit.unit}`.toLowerCase(),
      });
    }
    // Among equally popular items, a shorter name is usually the plainer product.
    this.entries.sort((a, b) => b.popularity - a.popularity || a.name.length - b.name.length || compareName(a.hit, b.hit));
    this.entries.forEach(({ text }, position) => {
      for (const word of text.match(/[a-z0-9.-]+/g) ?? []) {
        for (let i = 0; i < word.length; i++) {
          for (let size = 1; size <= 3 && i + size <= word.length; size++) {
            const gram = word.slice(i, i + size);
            const list = this.postings.get(gram);
            if (!list) this.postings.set(gram, [position]);
            else if (list.at(-1) !== position) list.push(position);
          }
        }
      }
    });
  }

  basket(group: Group, offset: number, limit: number): Result {
    const items = this.groups[group];
    return { hits: items.slice(offset, offset + limit), total: items.length };
  }

  private candidates(terms: string[]) {
    let shortest: number[] | undefined;
    for (const term of terms) {
      const size = Math.min(term.length, 3);
      for (let i = 0; i + size <= term.length; i++) {
        const list = this.postings.get(term.slice(i, i + size));
        if (!list) return [];
        if (!shortest || list.length < shortest.length) shortest = list;
      }
    }
    return shortest ?? [];
  }

  search(terms: string[], offset: number, limit: number): Result {
    const key = `${offset}:${limit}:${terms.join(" ")}`;
    const cached = this.pages.get(key);
    if (cached) {
      this.pages.delete(key);
      this.pages.set(key, cached);
      return cached;
    }

    // Verify full substrings after candidate selection. A shared trigram alone
    // doesn't prove a match. Rank products that are
    // the searched thing first, then phrase, whole-name-word and other hits.
    const exact: Entry[] = [];
    const buckets: SearchHit[][] = [[], [], [], []];
    const candidates = this.candidates(terms);
    if (candidates.length) {
      const escaped = terms.map(escapeRegex);
      const phrase = new RegExp(`\\b${escaped.join("\\s*")}`);
      const isNoun = new RegExp(`\\b${escaped.join("\\s*")}(?:es|s)?$`);
      const words = escaped.map(word => new RegExp(`\\b${word}\\b`));
      for (const position of candidates) {
        const entry = this.entries[position];
        const { text, name, noun, hit } = entry;
        if (!terms.every(term => text.includes(term))) continue;
        if (isNoun.test(noun)) {
          exact.push(entry);
          continue;
        }
        // Searching a category name ("bubble tea") lists its products before loose name matches.
        const rank = isNoun.test(hit.category.toLowerCase()) ? 0 : phrase.test(name) ? 1 : words.every(word => word.test(name)) ? 2 : 3;
        buckets[rank].push(hit);
      }
    }
    // Favour the usual category, so milk to drink comes before milk for pets, but
    // not over a clearly more popular item that happens to be filed elsewhere.
    const categories = new Map<string, number>();
    for (const { hit: { category } } of exact) categories.set(category, (categories.get(category) ?? 0) + 1);
    const score = ({ popularity, hit }: Entry) => popularity + 0.5 * categories.get(hit.category)! / exact.length;
    exact.sort((a, b) => score(b) - score(a));
    const hits = exact.map(({ hit }) => hit).concat(...buckets);
    const result = { hits: hits.slice(offset, offset + limit), total: hits.length };
    if (key.length <= 256) {
      if (this.pages.size >= MAX_CACHED_PAGES) this.pages.delete(this.pages.keys().next().value!);
      this.pages.set(key, result);
    }
    return result;
  }
}
