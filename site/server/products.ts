import raw from '../src/data/products.json' with { type: 'json' };
import { towers, type Tower } from '../src/catalog/data.ts';
import type { GoodCard, GoodDetails, MatchKind } from '../src/assistant/protocol.ts';
import { foldLetters, gluedLetterNames, markRuns, normalizeSpoken } from './speech-norm.ts';
import { toRussianTerms } from '../src/i18n/terms.ts';

export type { MatchKind };

/**
 * Everything the site sells, in one list: the 112 LEP towers of the lineup and the 1082 products of
 * the «Изделия» section. The assistant finds goods here; the records are the ones the site shows.
 */

interface RawCell { t: string }
interface RawItem { slug: string; name: string; mark: string; draw: string | null; drawKind?: string | null; note: string; tables: RawCell[][][]; keys: { mass?: number; H?: number; doc?: string } }
interface RawGroup { id: string; title: string; items: RawItem[] }
interface RawCategory { id: string; title: string; groups: RawGroup[] }

export interface Good {
  slug: string;
  kind: 'tower' | 'item';
  mark: string;
  /** full product name as on the site */
  name: string;
  /** section of the catalogue: "Металлоконструкции 0,4–35 кВ · Траверсы ТМ" */
  group: string;
  /** preview picture, relative to the site root; null when the product has no picture */
  image: string | null;
  mass: number | null;
  H: number | null;
  /** drawing, album or typical project number */
  doc: string | null;
  /** the picture is an illustration of the product type, not this mark's drawing */
  illustration: boolean;
  /** comparable skeleton of the mark */
  runs: string[];
  /** lower-cased words of the name and group, for search by words */
  words: string[];
}

const categories = (raw as unknown as { categories: RawCategory[] }).categories;

const wordsOf = (s: string) => (foldLetters(s).match(/[а-я]{3,}/g) ?? []).map(stem);
/** a crude stem: the case and number ending is cut, so "ростверк", "ростверки", "траверса", "траверсы", "траверсу" meet */
const ENDING = /(ами|ями|ого|его|ому|ему|ых|их|ым|им|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ом|ем|ах|ях|а|я|ы|и|у|ю|е|о|ь|й)$/;
export const stem = (w: string) => {
  const s = w.replace(ENDING, '');
  return s.length >= 3 ? s : w;
};

const fromTower = (t: Tower): Good => ({
  slug: t.slug,
  kind: 'tower',
  mark: t.mark,
  name: `Стальная опора ВЛ ${t.kv} кВ ${t.mark}`,
  group: `Опоры ЛЭП · ${t.kv} кВ`,
  image: t.svgTower,
  mass: t.mass,
  H: t.H,
  doc: t.project,
  illustration: false,
  runs: markRuns(t.mark),
  words: wordsOf(`опора ЛЭП ВЛ ${t.kv} кВ стальная металлическая решетчатая`),
});

const fromItem = (it: RawItem, cat: RawCategory, g: RawGroup): Good => ({
  slug: it.slug,
  kind: 'item',
  mark: it.mark,
  name: it.name,
  group: `${cat.title} · ${g.title}`,
  image: it.draw ? `products/${it.draw}-s.webp` : null,
  mass: it.keys.mass ?? null,
  H: it.keys.H ?? null,
  doc: it.keys.doc ?? null,
  illustration: it.drawKind === 'photo',
  runs: markRuns(it.mark),
  words: wordsOf(`${it.name} ${g.title} ${cat.title}`),
});

export const goods: Good[] = [...towers.map(fromTower), ...categories.flatMap(c => c.groups.flatMap(g => g.items.map(it => fromItem(it, c, g))))];
export const goodBySlug = new Map(goods.map(g => [g.slug, g]));
const itemBySlug = new Map(categories.flatMap(c => c.groups.flatMap(g => g.items.map(it => [it.slug, it] as const))));
const towerBySlug = new Map(towers.map(t => [t.slug, t]));

/** Characteristics of one product as label/value pairs, straight from the record's table. */
export function specsOf(slug: string): { label: string; value: string }[] {
  const t = towerBySlug.get(slug);
  if (t) return t.specs.filter(s => s.label !== 'Наименование изделия');
  const it = itemBySlug.get(slug);
  if (!it) return [];
  const rows: { label: string; value: string }[] = [];
  for (const table of it.tables) {
    if (table.length < 2) continue;
    const head = table[0].map(c => c.t);
    // a two-column table is "parameter — value"; a wider one is a list of variants: keep its rows as text
    if (head.length === 2) {
      for (const r of table.slice(1)) if (r[0]?.t && r[1]?.t) rows.push({ label: r[0].t, value: r[1].t });
    } else {
      for (const r of table.slice(1, 13)) rows.push({ label: r[0]?.t ?? '', value: r.slice(1).map((c, k) => `${head[k + 1] ?? ''}: ${c.t}`).join('; ') });
    }
    if (rows.length >= 40) break;
  }
  return rows.slice(0, 40);
}

export const noteOf = (slug: string) => itemBySlug.get(slug)?.note ?? null;

export const toGoodCard = (g: Good): GoodCard => ({ slug: g.slug, kind: g.kind, mark: g.mark, name: g.name, group: g.group, image: g.image, illustration: g.illustration, mass: g.mass, H: g.H, doc: g.doc });
export const toGoodDetails = (g: Good): GoodDetails => ({ ...toGoodCard(g), specs: specsOf(g.slug), note: noteOf(g.slug) });

// ---------------------------------------------------------------------------------------------
// Matching

export interface Match {
  good: Good;
  kind: MatchKind;
  /** 0–1: how sure the match is */
  score: number;
}

const byFirstRun = new Map<string, Good[]>();
for (const g of goods) {
  const k = g.runs[0] ?? '';
  byFirstRun.set(k, [...(byFirstRun.get(k) ?? []), g]);
}

const isDigits = (s: string) => /^\d+$/.test(s);

/** Damerau–Levenshtein distance (optimal string alignment), for short strings. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/**
 * Other ways a dictated number can be read: "двести двадцать два" may be 222 or "220-2";
 * "сто десять два" arrives as 110 2 already. Only splits into a round part and a small rest.
 */
function splits(n: string): string[][] {
  const v = Number(n);
  const out: string[][] = [];
  if (!Number.isFinite(v) || v < 21) return out;
  for (const round of [1000, 100, 10]) {
    const rest = v % round;
    const head = v - rest;
    if (head > 0 && rest > 0 && rest < round) out.push([String(head), String(rest)]);
  }
  return out;
}

interface Reading {
  runs: string[];
  /** for an alternative reading: the positions of the two parts a dictated number was split into */
  split?: [number, number];
}

/**
 * The query as runs, plus alternative readings of the numbers that were dictated in words
 * ("двести двадцать два" → 222 or 220 2). Digits the visitor typed are taken as written.
 */
function readings(runs: string[], spokenNumbers: Set<string>): Reading[] {
  const out: Reading[] = [{ runs }];
  runs.forEach((r, i) => {
    if (isDigits(r) && spokenNumbers.has(r)) for (const s of splits(r)) out.push({ runs: [...runs.slice(0, i), ...s, ...runs.slice(i + 1)], split: [i, i + 1] });
  });
  // letter names glued into one word ("тэм 56" for «тэ эм пятьдесят шесть»)
  runs.forEach((r, i) => {
    const g = isDigits(r) ? null : gluedLetterNames(r);
    if (g) out.push({ runs: [...runs.slice(0, i), g, ...runs.slice(i + 1)], split: [i, i] });
  });
  return out.slice(0, 10);
}

/** Start positions where the mark's runs occur in the query as a contiguous run sequence. */
function occurrences(query: string[], mark: string[]): number[] {
  const at: number[] = [];
  if (!mark.length || mark.length > query.length) return at;
  outer: for (let i = 0; i + mark.length <= query.length; i++) {
    for (let k = 0; k < mark.length; k++) if (query[i + k] !== mark[k]) continue outer;
    at.push(i);
  }
  return at;
}
const occurs = (query: string[], mark: string[]) => occurrences(query, mark).length > 0;
/** a split reading counts only if the mark takes both parts of the dictated number */
const coversSplit = (start: number, len: number, r: Reading) => !r.split || (start <= r.split[0] && start + len > r.split[1]);

/** Cost of reading the query window as this mark: letter slips are cheap, digit slips are not. */
function windowCost(win: string[], mark: string[]): number {
  let cost = 0;
  for (let k = 0; k < mark.length; k++) {
    const a = win[k];
    const b = mark[k];
    if (a === b) continue;
    if (isDigits(a) !== isDigits(b)) return Infinity;
    const d = editDistance(a, b);
    // a digit run must keep its length and may differ in one digit at most
    if (isDigits(a)) {
      if (a.length !== b.length || d > 1) return Infinity;
      cost += 1.5;
    } else {
      if (d > Math.max(1, Math.floor(b.length / 2))) return Infinity;
      cost += d * 0.6;
    }
  }
  return cost;
}

export interface FindOptions {
  limit?: number;
  /** restrict to towers or to the «Изделия» products */
  kind?: 'tower' | 'item' | null;
}

/**
 * Finds goods named in free text: a dictated phrase, a line of a specification, a typed query.
 * Order of confidence: the exact mark → every mark of a named family ("П110") → a mark one slip
 * away ("ТМ-65" for "ТМ-56" is not offered: digit runs must keep their length and differ in at most
 * one digit) → products whose name shares the query's words ("траверса", "мачта телескопическая").
 */
export function findGoods(asked: string, o: FindOptions = {}): Match[] {
  // English and Kazakh product words become the catalogue's Russian ones; marks stay as they are
  const text = toRussianTerms(asked);
  const limit = o.limit ?? 8;
  const pool = o.kind ? goods.filter(g => g.kind === o.kind) : goods;
  const spoken = normalizeSpoken(text);
  const qRuns = markRuns(spoken);
  // numbers that were said in words (not typed as digits): only these may be read another way
  const typed = new Set(foldLetters(text).match(/\d+/g) ?? []);
  const spokenNumbers = new Set(qRuns.filter(r => isDigits(r) && !typed.has(r)));
  const qWords = new Set(wordsOf(spoken));
  const found = new Map<string, Match>();
  const add = (good: Good, kind: MatchKind, score: number) => {
    const prev = found.get(good.slug);
    if (!prev || prev.score < score) found.set(good.slug, { good, kind, score });
  };
  // words of the query that also occur in a product's name raise its score among equals
  const wordBonus = (g: Good) => {
    if (!qWords.size) return 0;
    let hit = 0;
    for (const w of g.words) if (qWords.has(w)) hit++;
    return Math.min(0.04, hit * 0.01);
  };

  const alts = readings(qRuns, spokenNumbers);
  // 1. exact: the whole mark occurs in the query
  for (const r of alts) {
    for (const g of pool) {
      if (occurrences(r.runs, g.runs).some(at => coversSplit(at, g.runs.length, r))) add(g, 'exact', (r.split ? 0.8 : 0.95) + g.runs.length * 0.002 + wordBonus(g));
    }
  }
  // a mark found inside a longer found mark is not what was meant ("П110-2" inside "П110-2В")
  const exact = [...found.values()].filter(m => m.kind === 'exact');
  for (const m of exact) {
    if (exact.some(o => o !== m && o.good.runs.length > m.good.runs.length && occurs(o.good.runs, m.good.runs) && o.score >= 0.9)) found.delete(m.good.slug);
  }

  // 2. family: the query names the beginning of marks ("П110", "ТМ"): every mark of it is offered,
  // even when one product happens to be called exactly that, so the visitor can say which one
  {
    for (let i = 0; i < qRuns.length; i++) {
      if (isDigits(qRuns[i])) continue;
      const head = qRuns.slice(i, i + 2);
      if (head.length < 1) continue;
      for (const g of byFirstRun.get(head[0]) ?? []) {
        if (o.kind && g.kind !== o.kind) continue;
        if (g.runs.length > head.length && head.every((r, k) => g.runs[k] === r) && (head.length === 2 || qRuns.length === 1)) add(g, 'family', 0.55 + wordBonus(g));
      }
    }
  }
  if (![...found.values()].some(m => m.score >= 0.9)) {
    // 3. fuzzy: a window of the query one slip away from a mark
    for (const r of alts) {
      const runs = r.runs;
      for (const g of pool) {
        const n = g.runs.length;
        if (n < 2 || n > runs.length) continue;
        for (let i = 0; i + n <= runs.length; i++) {
          if (!coversSplit(i, n, r)) continue;
          const c = windowCost(runs.slice(i, i + n), g.runs);
          if (c < 2.5) add(g, 'fuzzy', Math.max(0.3, 0.75 - c * 0.15) + wordBonus(g));
        }
      }
    }
  }
  // 4. words: the name shares the query's words (only when nothing was found by mark)
  if (!found.size && qWords.size) {
    const scored = pool
      .map(g => {
        let hit = 0;
        for (const w of qWords) if (g.words.includes(w)) hit++;
        return { g, hit };
      })
      .filter(x => x.hit > 0);
    const best = Math.max(0, ...scored.map(x => x.hit));
    for (const { g, hit } of scored) if (hit === best) add(g, 'words', 0.3 + 0.1 * Math.min(hit, 3) / qWords.size);
  }
  // the same mark in the tower lineup and among «Изделия»: the lineup entry (full data) comes first
  const lineupFirst = (a: Match, b: Match) => (a.good.kind === b.good.kind ? 0 : a.good.kind === 'tower' ? -1 : 1);
  return [...found.values()].sort((a, b) => b.score - a.score || a.good.mark.localeCompare(b.good.mark, 'ru') || lineupFirst(a, b)).slice(0, limit);
}

/** Matches that are equally good: the caller must ask which one was meant instead of picking one. */
export function isAmbiguous(matches: Match[]): boolean {
  if (!matches.length) return false;
  const [a, b] = matches;
  if (a.kind !== 'exact') return true;
  /** the lineup tower and the same tower listed again among «Изделия» are one product, not a choice */
  const sameTower = (x: Match, y: Match) => x.good.mark === y.good.mark && (x.good.kind === 'tower' || y.good.kind === 'tower');
  if (b && b.score >= a.score - 0.03 && !sameTower(a, b)) return true;
  // the exact mark is also the beginning of other marks that were found, and they go on with a number:
  // "П110" may mean "П110-2". A letter after it is a variant of that same mark ("ТМ-1" and "ТМ-1с",
  // "ПС110-5" and "ПС110-5В"): the visitor who named "ТМ-1" asked for ТМ-1.
  return matches.some(m => m.kind === 'family' && m.good.runs.length > a.good.runs.length && a.good.runs.every((r, k) => m.good.runs[k] === r) && m.good.runs.slice(a.good.runs.length).some(isDigits));
}

/** One product for a reference the model or the visitor gave: a slug or a mark in any spelling. */
export function resolveGood(ref: string): Good | null {
  const raw = ref.trim();
  if (!raw || raw.length > 80) return null;
  const direct = goodBySlug.get(raw.toLowerCase());
  if (direct) return direct;
  const runs = markRuns(normalizeSpoken(raw));
  const same = goods.filter(g => g.runs.length === runs.length && g.runs.every((r, k) => r === runs[k]));
  if (same.length === 1) return same[0];
  // a lineup tower that is also listed among «Изделия» under the same mark
  const towers = same.filter(g => g.kind === 'tower');
  return towers.length === 1 && same.every(g => g.mark === towers[0].mark) ? towers[0] : null;
}
