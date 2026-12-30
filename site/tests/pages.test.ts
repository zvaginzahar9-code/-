import { describe, expect, it } from 'vitest';
import { buildPages, catalogPath, fileOf, fonts, itemPath, LANGS, loadCatalog, SITE, stylesheet, towerPath } from '../pages/render.ts';
import { PAGE_TEXT } from '../pages/strings.ts';

const root = new URL('../', import.meta.url);
const cat = loadCatalog(root);
const { pages, sitemap } = buildPages(cat, { css: '/p/page.css?v=test' });
const items = cat.categories.flatMap(c => c.groups.flatMap(g => g.items));

const ld = (html: string) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]);

describe('product pages', () => {
  it('gives every tower and every product a page in each language, and a catalogue page', () => {
    expect(pages.size).toBe(LANGS.length * (cat.towers.length + items.length + 1));
    for (const l of LANGS) {
      expect(pages.has(catalogPath(l))).toBe(true);
      for (const t of cat.towers) expect(pages.has(towerPath(l, t.slug))).toBe(true);
      for (const i of items) expect(pages.has(itemPath(l, i.slug))).toBe(true);
    }
  });

  it('writes pages where vercel.json cleanUrls serves them', () => {
    expect(fileOf('/opora/p110-5')).toBe('opora/p110-5.html');
    expect(fileOf('/kk/izdelie/hardware-tm-1')).toBe('kk/izdelie/hardware-tm-1.html');
  });

  it('names its own address, its other languages and its language', () => {
    const html = pages.get('/kk/opora/p110-5')!;
    expect(html).toContain('<html lang="kk">');
    expect(html).toContain(`<link rel="canonical" href="${SITE}/kk/opora/p110-5" />`);
    for (const [l, p] of [['ru', '/opora/p110-5'], ['kk', '/kk/opora/p110-5'], ['en', '/en/opora/p110-5'], ['x-default', '/opora/p110-5']])
      expect(html).toContain(`hreflang="${l}" href="${SITE}${p}"`);
  });

  it('shows the figures the catalogue has for a tower, with its own title and description', () => {
    const t = cat.towers.find(x => x.slug === 'p110-5')!;
    const html = pages.get('/opora/p110-5')!;
    expect(html).toContain('<title>П110-5 — Стальная опора ВЛ 110 кВ | Энергоконструкция</title>');
    expect(html).toMatch(/<meta name="description" content="Стальная опора ВЛ 110 кВ П110-5\. Высота 28 м/);
    for (const s of t.specs) expect(html).toContain(s.label.replace(/&/g, '&amp;'));
    expect(html).toContain(`src="/${t.orig!.src}"`);
  });

  it('marks up a product for search engines, with breadcrumbs and the maker', () => {
    const g = ld(pages.get('/izdelie/hardware-tm-1')!)['@graph'];
    const product = g.find((x: { '@type': string }) => x['@type'] === 'Product');
    expect(product).toMatchObject({ sku: 'ТМ-1', name: 'Траверса ТМ-1', url: `${SITE}/izdelie/hardware-tm-1`, manufacturer: { '@id': `${SITE}/#org` } });
    expect(g.find((x: { '@type': string }) => x['@type'] === 'BreadcrumbList').itemListElement).toHaveLength(4);
    expect(g.some((x: { '@type': string }) => x['@type'] === 'Organization')).toBe(true);
  });

  it('never prints a price', () => {
    for (const html of pages.values()) expect(html).not.toMatch(/"price"|₸|тенге/);
  });

  it('links the request button to the form on the main page with the mark filled in', () => {
    expect(pages.get('/opora/p110-5')).toContain('href="/?request=%D0%9F110-5&amp;kind=opora#request"');
    expect(pages.get('/en/izdelie/hardware-tm-1')).toContain('href="/?lang=en&amp;request=%D0%A2%D0%9C-1&amp;kind=izdelie#request"');
    expect(pages.get('/en/izdelie/hardware-tm-1')).toContain('href="/?lang=en#/izdelie/hardware-tm-1"');
  });

  it('has the interface of a Kazakh or English page in its language', () => {
    for (const l of ['kk', 'en'] as const) {
      const html = pages.get(towerPath(l, 'p110-5'))! + pages.get(itemPath(l, 'hardware-tm-1'))!;
      for (const ru of ['Характеристики', 'Главная', 'Запросить расчёт', 'Высота опоры H, м', 'Телефон', 'Весь каталог']) {
        if ((PAGE_TEXT[ru]?.[l] ?? cat.dicts[l].ui[ru]) === ru) continue; // the same word in both languages
        expect(html, `${l}: ${ru}`).not.toContain(`>${ru}<`);
      }
    }
  });

  it('escapes catalogue text', () => {
    for (const html of pages.values()) {
      const body = html.slice(html.indexOf('<body>'));
      expect(body).not.toMatch(/<(?!\/?(body|sup|a|b|p|h1|h2|h3|ul|ol|li|nav|span|div|img|svg|path|table|thead|tbody|tr|th|td|figure|figcaption|article|section|header|footer|main|br)\b)[a-z]/i);
    }
  });

  it('lists every page in the sitemap, with its languages', () => {
    const locs = sitemap.match(/<loc>/g)!.length;
    expect(locs).toBe(pages.size + 1);
    expect(sitemap).toContain(`<loc>${SITE}/en/izdelie/hardware-tm-1</loc>`);
    expect(sitemap).toContain(`<xhtml:link rel="alternate" hreflang="kk" href="${SITE}/kk/opora/p110-5"/>`);
  });

  it('brings its own stylesheet and the fonts of the main page', () => {
    expect(stylesheet(root).href).toMatch(/^\/p\/page\.css\?v=[0-9a-f]{10}$/);
    const f = fonts(root);
    expect(f.files.map(x => x.name)).toEqual(expect.arrayContaining(['geologica-cyrillic-ext-shrp-normal.woff2', 'ibm-plex-mono-cyrillic-400-normal.woff2']));
    expect(f.css).toContain("url(/p/fonts/geologica-cyrillic-shrp-normal.woff2) format('woff2')");
  });
});
