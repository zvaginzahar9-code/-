import raw from '../src/data/products.json' with { type: 'json' };
import { towers } from '../src/catalog/data.ts';
import { VOLTAGES, type UiAction } from '../src/assistant/protocol.ts';

/**
 * The catalogue as a table of contents: the tower lineup by voltage class, and the «Изделия»
 * section by category and series. It answers "what do you have for…" and says which tab and
 * series of the page to open, so the visitor does not have to look for them.
 */

interface RawItem { slug: string; name: string; mark: string; keys: { mass?: number; H?: number } }
interface RawGroup { id: string; title: string; items: RawItem[] }
interface RawCategory { id: string; title: string; groups: RawGroup[] }
const categories = (raw as unknown as { categories: RawCategory[] }).categories;

export const LINEUP = 'lineup';
const LINEUP_TITLE = 'Линейка опор ЛЭП 35–500 кВ';
const kvGroups = VOLTAGES.map(kv => ({ id: `${LINEUP}-${kv}`, kv, title: `${kv} кВ`, towers: towers.filter(t => t.kv === kv) })).filter(g => g.towers.length);

const countOf = (c: RawCategory) => c.groups.reduce((n, g) => n + g.items.length, 0);
/** how many items of a series are listed for the model; the page shows them all */
const MAX_ITEMS = 40;
const EXAMPLES = 6;

/** The table of contents for the tool's description: every id the tool takes, with what it holds. */
export const catalogContents = [
  `${LINEUP} — ${LINEUP_TITLE} (${towers.length}): ${kvGroups.map(g => `${g.id} ${g.title} (${g.towers.length})`).join(', ')}`,
  ...categories.map(c => `${c.id} — ${c.title} (${countOf(c)}): ${c.groups.map(g => `${g.id} ${g.title} (${g.items.length})`).join(', ')}`),
].join('\n');

export interface Browsed {
  result: Record<string, unknown>;
  /** what the page does to show it */
  action: UiAction;
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, ' ').trim();

/** An id of the table of contents; a title the model wrote instead of an id is taken too. */
function resolve(ref: string): { cat: RawCategory; group: RawGroup | null } | { kv: number | null } | null {
  const r = ref.trim().toLowerCase();
  if (r === LINEUP) return { kv: null };
  const kv = kvGroups.find(g => g.id === r);
  if (kv) return { kv: kv.kv };
  for (const cat of categories) {
    if (cat.id === r) return { cat, group: null };
    const group = cat.groups.find(g => g.id === r);
    if (group) return { cat, group };
  }
  const f = fold(ref);
  if (!f) return null;
  for (const cat of categories) {
    const group = cat.groups.find(g => fold(g.title) === f);
    if (group) return { cat, group };
    if (fold(cat.title) === f) return { cat, group: null };
  }
  return null;
}

/** null — the whole table of contents; otherwise what the id holds. Null when the id is unknown. */
export function browse(ref: string | null): Browsed | null {
  if (ref === null) {
    return {
      result: {
        lineup: { id: LINEUP, title: LINEUP_TITLE, count: towers.length, by_voltage: kvGroups.map(g => ({ id: g.id, title: g.title, count: g.towers.length })) },
        items_section: categories.map(c => ({ id: c.id, title: c.title, count: countOf(c), series: c.groups.map(g => ({ id: g.id, title: g.title, count: g.items.length })) })),
      },
      action: { kind: 'section', section: 'items' },
    };
  }
  const found = resolve(ref);
  if (!found) return null;

  if ('kv' in found) {
    if (found.kv === null) {
      return {
        result: { title: LINEUP_TITLE, count: towers.length, by_voltage: kvGroups.map(g => ({ id: g.id, title: g.title, count: g.towers.length, examples: g.towers.slice(0, EXAMPLES).map(t => t.mark) })) },
        action: { kind: 'filter', kv: null, query: null, view: null },
      };
    }
    const list = kvGroups.find(g => g.kv === found.kv)!.towers;
    return {
      result: {
        title: `${LINEUP_TITLE}: ${found.kv} кВ`,
        count: list.length,
        towers: list.slice(0, MAX_ITEMS).map(t => ({ mark: t.mark, H_m: t.H, mass_kg: t.mass })),
        ...(list.length > MAX_ITEMS ? { listed: MAX_ITEMS } : {}),
      },
      action: { kind: 'filter', kv: found.kv, query: null, view: null },
    };
  }

  const { cat, group } = found;
  if (!group) {
    return {
      result: {
        title: cat.title,
        count: countOf(cat),
        series: cat.groups.map(g => ({ id: g.id, title: g.title, count: g.items.length, examples: g.items.slice(0, EXAMPLES).map(i => i.mark) })),
      },
      action: { kind: 'items', cat: cat.id, group: null, label: cat.title },
    };
  }
  return {
    result: {
      title: `${cat.title} · ${group.title}`,
      count: group.items.length,
      items: group.items.slice(0, MAX_ITEMS).map(i => ({ mark: i.mark, name: i.name, mass_kg: i.keys.mass ?? null, H_m: i.keys.H ?? null })),
      ...(group.items.length > MAX_ITEMS ? { listed: MAX_ITEMS, note: 'Перечислены не все: на странице показаны все марки серии.' } : {}),
    },
    action: { kind: 'items', cat: cat.id, group: group.id, label: `${cat.title} · ${group.title}` },
  };
}
