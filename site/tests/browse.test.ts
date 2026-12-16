import { describe, expect, it } from 'vitest';
import { browse, catalogContents } from '../server/browse';
import { goods } from '../server/products';
import { runTool, toolDefinitions } from '../server/tools';

const action = (o: ReturnType<typeof runTool>) => o.events?.find(e => e.t === 'action')?.action;

describe('the table of contents', () => {
  it('names every category and series with its size, for the model to pick from', () => {
    for (const id of ['lineup', 'lineup-110', 'portals', 'hardware-1', 'lightning-4', 'concrete-4']) expect(catalogContents).toContain(id);
    expect(catalogContents).toContain('Траверсы ТМ (115)');
    expect(toolDefinitions.find(t => t.name === 'browse_catalog')!.description).toContain('portals — Порталы ОРУ (8)');
  });

  it('counts every product of the site exactly once', () => {
    const whole = browse(null)!.result as { lineup: { count: number }; items_section: { count: number }[] };
    expect(whole.lineup.count + whole.items_section.reduce((n, c) => n + c.count, 0)).toBe(goods.length);
  });
});

describe('browsing', () => {
  it('a category gives its series with examples and opens its tab', () => {
    const b = browse('portals')!;
    expect(b.result).toMatchObject({ title: 'Порталы ОРУ', count: 8 });
    expect((b.result.series as { examples: string[] }[])[0].examples).toContain('ПС-110');
    expect(b.action).toEqual({ kind: 'items', cat: 'portals', group: null, label: 'Порталы ОРУ' });
  });

  it('a series gives its marks and opens it', () => {
    const b = browse('hardware-1')!;
    expect(b.result.count).toBe(115);
    expect((b.result.items as unknown[]).length).toBe(40); // the page shows them all
    expect(b.result.note).toBeTruthy();
    expect(b.action).toMatchObject({ kind: 'items', cat: 'hardware', group: 'hardware-1' });
  });

  it('a voltage class of the lineup filters the lineup', () => {
    const b = browse('lineup-110')!;
    expect((b.result.towers as { mark: string }[]).map(t => t.mark)).toContain('П110-2');
    expect(b.action).toEqual({ kind: 'filter', kv: 110, query: null, view: null });
  });

  it('takes a title written instead of an id', () => {
    expect(browse('Молниеотводы')!.action).toMatchObject({ kind: 'items', cat: 'lightning', group: null });
    expect(browse('Траверсы ТМ')!.action).toMatchObject({ kind: 'items', group: 'hardware-1' });
  });

  it('refuses what is not in the catalogue', () => {
    expect(browse('pools')).toBeNull();
    expect(runTool('browse_catalog', { section: 'pools', show_on_page: true }).isError).toBe(true);
    expect(runTool('browse_catalog', { section: 42, show_on_page: true }).isError).toBe(true);
  });
});

describe('the browse_catalog tool', () => {
  it('opens the section on the page only when asked', () => {
    expect(action(runTool('browse_catalog', { section: 'lightning-4', show_on_page: true }))).toMatchObject({ kind: 'items', cat: 'lightning', group: 'lightning-4' });
    expect(runTool('browse_catalog', { section: 'lightning-4', show_on_page: false }).events).toEqual([]);
  });

  it('with no section reads the whole contents and takes the visitor to «Изделия»', () => {
    expect(action(runTool('browse_catalog', { section: null, show_on_page: true }))).toEqual({ kind: 'section', section: 'items' });
  });
});
