import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { indexPage } from '../server/site-text';
import { searchSite, siteParts } from '../server/site';
import { runTool } from '../server/tools';
// @ts-expect-error plain script without types
import { siteIndexJson } from '../scripts/site_index.mjs';

describe('the index of the page', () => {
  it('is built from the current index.html', () => {
    expect(readFileSync(new URL('../src/data/site.json', import.meta.url), 'utf8'), 'src/data/site.json is stale — run `node scripts/site_index.mjs`').toBe(siteIndexJson());
  });

  it('covers every section a visitor reads', () => {
    const anchors = new Set(siteParts.map(p => p.anchor));
    for (const a of ['top', 'mission-t', 'synergy-t', 'production', 'zinc-t', 'products-t', 'adv-t', 'experience', 'request', 'contacts']) expect(anchors).toContain(a);
    for (const p of siteParts) {
      expect(p.text.trim()).not.toBe('');
      expect(p.section).not.toBe('');
    }
  });

  it('leaves out text the page rewrites, hides or uses as controls', () => {
    const all = siteParts.map(p => p.text).join('\n');
    expect(all).not.toMatch(/\d+ из \d+/); // live counters
    expect(all).not.toContain('Листайте'); // aria-hidden hint
    expect(all).not.toContain('Отправить запрос'); // the form
  });

  it('addresses a block by a selector and its number among all elements matching it', () => {
    const html = `<main><section id="s"><h2 class="h2">T</h2>
      <div class="col"><p class="name">A</p><p>B&nbsp;<b>bold</b></p></div>
      <div class="col"><p><span class="k">Тел</span>+7</p></div>
      <p aria-hidden="true">hidden</p><p class="x" aria-live="polite">1 из 2</p>
      <dl class="facts"><div><dt>18</dt><dd>лет</dd></div></dl></section></main>`;
    const parts = indexPage(html);
    expect(parts.map(p => [p.sel, p.n, p.text])).toEqual([
      ['h2.h2', 0, 'T'],
      ['p.name', 0, 'A'],
      // "p.name" is also ".col > p": the page counts it, so the next one is number 1
      ['.col > p', 1, 'B bold'],
      ['.col > p', 2, 'Тел +7'],
      ['.facts > div', 0, '18 лет'],
    ]);
    expect(parts.every(p => p.anchor === 's' && p.section === 'T')).toBe(true);
  });
});

describe('search over the site', () => {
  const top = (q: string) => searchSite(q)[0]?.part.text ?? '';

  it('finds the block that answers', () => {
    expect(top('оборудование плазменная резка')).toContain('плазменной резки');
    expect(top('сертификаты ISO')).toContain('сертификаты');
    expect(top('Тенгиз')).toContain('Тенгиз');
    expect(top('телефон')).toContain('+7 777 684 60 70');
    expect(top('доставка')).toContain('Доставку');
    expect(top('горячее цинкование ГОСТ')).toContain('ГОСТ 9.307-2021');
  });

  it('finds a section by what visitors call it, and says the block itself did not match', () => {
    const [hit] = searchSite('адрес');
    expect(hit.part.anchor).toBe('contacts');
    expect(hit.inText).toBe(false);
  });

  it('takes a curated hint over a word that only begins like the query\'s', () => {
    // "контакты" once led to "опоры контактной сети" in the «Изделия» section
    for (const q of ['контакты', 'контакты адрес', 'адрес контакты местоположение']) expect(searchSite(q)[0].part.anchor, q).toBe('contacts');
  });

  it('finds nothing for what the site does not say', () => {
    expect(searchSite('бассейн футбол')).toEqual([]);
    expect(searchSite('')).toEqual([]);
  });
});

describe('the search_site tool', () => {
  const spot = (o: ReturnType<typeof runTool>) => o.events?.find(e => e.t === 'action')?.action;

  it('shows the found block on the page when asked', () => {
    const o = runTool('search_site', { query: 'плазменная резка', show_on_page: true });
    expect(spot(o)).toMatchObject({ kind: 'spot', anchor: 'production', sel: '.equip__list > li' });
    expect(JSON.stringify(o.result)).toContain('ECONOCUT3000');
  });

  it('shows the whole section when only the section matched', () => {
    expect(spot(runTool('search_site', { query: 'адрес', show_on_page: true }))).toMatchObject({ kind: 'spot', anchor: 'contacts', sel: null });
  });

  it('only reads when not asked to show, and acts on nothing it did not find', () => {
    expect(runTool('search_site', { query: 'плазменная резка', show_on_page: false }).events).toEqual([]);
    const none = runTool('search_site', { query: 'бассейн', show_on_page: true });
    expect(none.events ?? []).toEqual([]);
    expect(JSON.stringify(none.result)).toContain('не сказано');
  });

  it('refuses an empty query', () => {
    expect(runTool('search_site', { query: ' ', show_on_page: true }).isError).toBe(true);
  });
});
