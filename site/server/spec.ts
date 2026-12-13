import type { SpecCandidate, SpecLine } from '../src/assistant/protocol.ts';
import { findGoods, isAmbiguous, type Good } from './products.ts';

export type { SpecCandidate, SpecLine };

/**
 * A buyer's list of what is needed (a specification, a bill of materials, a letter) turned into
 * positions of the site's catalogue. Each line is read for a product reference, a quantity and a
 * unit; the product is found by the same matcher as in the chat (products.ts). Nothing is guessed:
 * a line whose mark is not certain lists its candidates for the buyer to choose from, and a line
 * with nothing found is kept with its own text so the factory can look at it.
 */

export const SPEC_LIMITS = { maxRows: 300, maxCells: 30, maxCellChars: 300, maxLines: 200 } as const;

const UNIT_WORDS: [RegExp, string][] = [
  [/^(?:шт|штук[аи]?|штука|pcs?|pieces?|дана|ед|единиц[аы]?)$/i, 'шт'],
  [/^(?:компл|комплект(?:а|ов)?|к-т|кт|sets?)$/i, 'компл'],
  [/^(?:т|тн|тонн[аы]?|t|tons?|tonnes?)$/i, 'т'],
  [/^(?:кг|kg)$/i, 'кг'],
  [/^(?:м|п\.?м|пог\.?\s?м|метр(?:ов|а)?|m)$/i, 'м'],
];
export function unitWord(word: string): string | null {
  const w = word.trim().replace(/\.$/, '').toLowerCase();
  for (const [re, unit] of UNIT_WORDS) if (re.test(w)) return unit;
  return null;
}

const HEADER = /наименован|обозначен|марк[аи]|кол(?:-|ич)|ед\.?\s?изм|^№|позици|description|quantity|qty|item|атауы|саны/i;
const NUMBER = /^\d{1,7}(?:[.,]\d{1,3})?$/;

const toNumber = (s: string) => Number(s.replace(',', '.'));

/** a row's cells → the text naming the product, its quantity and unit */
export function readRow(cells: string[]): { text: string; quantity: number | null; unit: string | null } | null {
  const clean = cells.map(c => c.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!clean.length) return null;
  if (clean.length === 1) return readLine(clean[0]);
  // a table row: a cell that is only a number is a quantity (or a row number at the start);
  // a cell that is only a unit is the unit; the rest names the product
  let quantity: number | null = null;
  let unit: string | null = null;
  const words: string[] = [];
  clean.forEach((c, i) => {
    const u = unitWord(c);
    if (u) return void (unit ??= u);
    if (NUMBER.test(c)) {
      if (i === 0 && /^\d{1,3}\.?$/.test(c) && clean.length > 2) return; // the row number
      quantity = toNumber(c); // the last number wins: quantity columns come after the name
      return;
    }
    const m = c.match(/^(\d{1,7}(?:[.,]\d{1,3})?)\s*([\p{L}.]+)$/u);
    if (m && unitWord(m[2])) {
      quantity = toNumber(m[1]);
      unit ??= unitWord(m[2]);
      return;
    }
    words.push(c);
  });
  const text = words.join(' ').trim();
  if (!text) return null;
  if (quantity === null) {
    const inner = readLine(text);
    if (inner) return { ...inner, unit: inner.unit ?? unit };
  }
  return { text, quantity, unit };
}

/** a line of text: "1. Траверса ТМ-56 — 40 шт." → the product text, 40, шт */
export function readLine(line: string): { text: string; quantity: number | null; unit: string | null } | null {
  let t = line.replace(/\s+/g, ' ').trim().replace(/^(?:\d{1,3}[.)]|[-•*–—])\s+/, '');
  if (!t) return null;
  let quantity: number | null = null;
  let unit: string | null = null;
  // "40 шт", "40шт.", "2,5 т" — the last such pair in the line
  const pairs = [...t.matchAll(/(?<![\p{L}\d-])(\d{1,7}(?:[.,]\d{1,3})?)\s*(шт|штук[аи]?|компл(?:ект(?:а|ов)?)?|к-т|тонн[аы]?|тн|т|кг|п\.?\s?м|м|pcs?|pieces?|sets?|kg|t|дана)\.?(?![\p{L}\d])/giu)];
  const pair = pairs.at(-1);
  if (pair) {
    quantity = toNumber(pair[1]);
    unit = unitWord(pair[2]);
    t = (t.slice(0, pair.index) + t.slice(pair.index! + pair[0].length)).trim();
  } else {
    // "ТМ-56 — 40", "ТМ-56; 40", "ТМ-56 x 40": a number set apart by a separator at the end.
    // A bare trailing number is not taken: in "Свая С 35" it is part of the mark.
    const tail = t.match(/(?:\s[-—–=x×*]\s*|[:;]\s*|\t+)(\d{1,7}(?:[.,]\d{1,3})?)$/u);
    if (tail && t.slice(0, tail.index).trim()) {
      quantity = toNumber(tail[1]);
      t = t.slice(0, tail.index).trim();
    }
  }
  t = t.replace(/[\s,;:—–-]+$/u, '').trim();
  return t ? { text: t, quantity, unit } : null;
}

const candidate = (g: Good): SpecCandidate => ({ slug: g.slug, mark: g.mark, name: g.name, group: g.group });

/** One line of the list → a catalogue position (or the candidates, or nothing). */
export function matchLine(row: { text: string; quantity: number | null; unit: string | null }): SpecLine {
  const found = findGoods(row.text, { limit: 12 });
  const base = { source: row.text, quantity: row.quantity, unit: row.unit };
  // a line with a mark ("Изделие XYZ-999") that matched only by its words names something else
  const namesMark = /[\p{L}]+[-\s]?\d|\d[-\s]?[\p{L}]/u.test(row.text);
  if (!found.length || (namesMark && found.every(m => m.kind === 'words'))) return { ...base, status: 'missing', slug: null, mark: null, name: null, candidates: [] };
  if (!isAmbiguous(found)) {
    const g = found[0].good;
    return { ...base, status: 'found', slug: g.slug, mark: g.mark, name: g.name, candidates: [] };
  }
  const seen = new Set<string>();
  const candidates = found
    .filter(m => m.kind !== 'words' || found.every(x => x.kind === 'words'))
    .map(m => m.good)
    .filter(g => !seen.has(g.mark) && seen.add(g.mark))
    .slice(0, 6)
    .map(candidate);
  return { ...base, status: candidates.length ? 'choose' : 'missing', slug: null, mark: null, name: null, candidates };
}

/** Rows of a table or lines of a text → catalogue positions. Header and total rows are skipped. */
export function readSpec(rows: string[][]): SpecLine[] {
  const out: SpecLine[] = [];
  for (const cells of rows.slice(0, SPEC_LIMITS.maxRows)) {
    const row = readRow(cells.slice(0, SPEC_LIMITS.maxCells).map(c => String(c ?? '').slice(0, SPEC_LIMITS.maxCellChars)));
    if (!row) continue;
    const plain = cells.join(' ');
    if (HEADER.test(plain) && !/\d/.test(plain.replace(/^\s*№/, ''))) continue;
    if (/^(?:итого|всего|total|барлығы)(?![\p{L}])/iu.test(row.text)) continue;
    if (!/[\p{L}]/u.test(row.text) || row.text.length < 2) continue;
    // a heading or a sentence of the document: no mark and no quantity
    if (!/\d/.test(row.text) && row.quantity === null) continue;
    out.push(matchLine(row));
    if (out.length >= SPEC_LIMITS.maxLines) break;
  }
  return out;
}
