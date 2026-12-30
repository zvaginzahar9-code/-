/**
 * A page of its own for every tower and every product, in Russian, Kazakh and English, built as
 * plain HTML when the site is built (vite.config.ts → productPages). The main page shows the same
 * products in its interactive sheets (#/opora/…, #/izdelie/…); these pages are what a search
 * engine indexes, what a shared link previews, and what opens without JavaScript.
 *
 *   /opora/<slug>     /kk/opora/<slug>     /en/opora/<slug>      a steel OHL tower
 *   /izdelie/<slug>   /kk/izdelie/<slug>   /en/izdelie/<slug>    any other product
 *   /katalog          /kk/katalog          /en/katalog           every product, as a list of links
 *
 * Only what the catalogue states is printed: no prices, no figures it does not have.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PAGE_TEXT } from './strings.ts';

export const SITE = 'https://energoconstruction.vercel.app';
export type Lang = 'ru' | 'kk' | 'en';
export const LANGS: Lang[] = ['ru', 'kk', 'en'];
const LANG_LABEL: Record<Lang, string> = { ru: 'RU', kk: 'KZ', en: 'EN' };
const LANG_NAME: Record<Lang, string> = { ru: 'Русский', kk: 'Қазақша', en: 'English' };
const OG_LOCALE: Record<Lang, string> = { ru: 'ru_RU', kk: 'kk_KZ', en: 'en_US' };
const PHONE = '+77776846070';
/** ELTO — материнская компания группы: её сайт и метки перехода с наших страниц. */
const ELTO = 'https://elto-v3.vercel.app';
const eltoLink = (lang: Lang) => `${ELTO}/${lang}?utm_source=energoconstruction&utm_medium=referral&utm_campaign=group`;
const PHONE_SHOWN = '+7 777 684 60 70';
const ADDRESS = 'Казахстан, Карагандинская область, город Караганда, район Әлихан Бөкейхан, учётный квартал 018, здание 20, офис 35, почтовый индекс 100012';

/* ───────────── data (the same files the page and the assistant read) ───────────── */

interface Spec { label: string; value: string }
export interface Tower {
  slug: string; mark: string; kv: number; svg: string; svgTower: string;
  draw: { w: number; h: number };
  H: number; h: number | null; L: number | null; mass: number | null; project: string | null;
  specs: Spec[];
  orig?: { src: string; w: number; h: number; series: string; title: string };
}
interface Cell { t: string; rs?: number; cs?: number }
export interface Item {
  slug: string; name: string; mark: string; draw: string | null; series: boolean;
  drawKind?: 'scheme' | 'sheet' | 'photo' | null; base?: string;
  sheet?: { series: string; title: string };
  note: string; tables: Cell[][][]; keys: { mass?: number; H?: number; doc?: string };
}
interface Group { id: string; title: string; items: Item[] }
interface Category { id: string; title: string; groups: Group[] }
export interface Catalog { towers: Tower[]; categories: Category[]; dicts: Record<Lang, { ui: Dict; data: Dict }> }
type Dict = Record<string, string>;

const json = (root: URL, f: string) => JSON.parse(readFileSync(new URL(f, root), 'utf8'));

/** root: the site folder (where index.html is). */
export function loadCatalog(root: URL): Catalog {
  const none = { ui: {}, data: {} };
  return {
    towers: json(root, 'src/data/catalog.json'),
    categories: json(root, 'src/data/products.json').categories,
    dicts: {
      ru: none,
      kk: { ui: json(root, 'src/i18n/ui.kk.json'), data: json(root, 'public/i18n/data.kk.json') },
      en: { ui: json(root, 'src/i18n/ui.en.json'), data: json(root, 'public/i18n/data.en.json') },
    },
  };
}

/* ───────────── text ───────────── */

const norm = (s: string) => s.replace(/[  \s]+/g, ' ').replace(/­/g, '').trim();
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (s: string, vars?: Record<string, string | number>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
const num = (n: number, digits = 2) =>
  n.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: digits }).replace(/ /g, ' ');
/** As the main page prints tower figures (src/core/env.ts fmt). */
const fmt = (n: number | null | undefined, digits = 1) =>
  n == null ? '—' : n.toLocaleString('ru-RU', { minimumFractionDigits: Number.isInteger(n) ? 0 : digits, maximumFractionDigits: digits }).replace(/ /g, ' ');

/** The page's translators, as src/i18n/i18n.ts has them: what a dictionary lacks stays Russian. */
function translator(cat: Catalog, lang: Lang) {
  const { ui, data } = cat.dicts[lang];
  const t = (ru: string, vars?: Record<string, string | number>) => {
    if (lang === 'ru') return fill(ru, vars);
    const own = PAGE_TEXT[ru]?.[lang];
    return fill(own ?? ui[ru] ?? ui[norm(ru)] ?? ru, vars);
  };
  const td = (ru: string) => (lang === 'ru' || !ru ? ru : data[ru] ?? data[norm(ru)] ?? ui[ru] ?? ru);
  const tName = (name: string, mark?: string) => {
    if (lang === 'ru' || !name) return name;
    if (data[name]) return data[name];
    if (mark && name.includes(mark)) {
      const p = data[name.replace(mark, '{M}')];
      if (p) return p.replace('{M}', mark);
    }
    return name;
  };
  return { t, td, tName };
}
type Tr = ReturnType<typeof translator>;

/* ───────────── addresses ───────────── */

const prefix = (lang: Lang) => (lang === 'ru' ? '' : `/${lang}`);
export const towerPath = (lang: Lang, slug: string) => `${prefix(lang)}/opora/${slug}`;
export const itemPath = (lang: Lang, slug: string) => `${prefix(lang)}/izdelie/${slug}`;
export const catalogPath = (lang: Lang) => `${prefix(lang)}/katalog`;
/** The main page in a language; extra query parameters before the hash. */
const home = (lang: Lang, hash = '', q: Record<string, string> = {}) => {
  const p = new URLSearchParams({ ...(lang === 'ru' ? {} : { lang }), ...q }).toString();
  return `/${p ? `?${p}` : ''}${hash}`;
};
const requestLink = (lang: Lang, mark: string, kind: 'opora' | 'izdelie') => home(lang, '#request', { request: mark, kind });
/** dist file of a page address: /kk/opora/p110-5 → kk/opora/p110-5.html (served without .html, vercel.json cleanUrls) */
export const fileOf = (path: string) => `${path.slice(1)}.html`;

/* ───────────── the frame every page shares ───────────── */

export interface Assets { css: string }

interface Frame {
  lang: Lang; tr: Tr; path: (l: Lang) => string;
  title: string; description: string; image?: string; body: string; ld: object[]; assets: Assets;
}

const ldJson = (o: object) => JSON.stringify(o).replace(/</g, '\\u003c');

function organization(tr: Tr) {
  return {
    '@type': 'Organization', '@id': `${SITE}/#org`, name: tr.t('ТОО «Энергоконструкция»'), url: `${SITE}/`, telephone: PHONE,
    parentOrganization: { '@type': 'Organization', name: 'ТОО «Энергосистемы ЭЛТО»', alternateName: 'ELTO', url: ELTO },
    address: { '@type': 'PostalAddress', addressCountry: 'KZ', addressRegion: 'Карагандинская область', addressLocality: 'Караганда', postalCode: '100012' },
  };
}

function crumbsLd(items: [string, string][]) {
  return { '@type': 'BreadcrumbList', itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + url })) };
}

function crumbsHtml(tr: Tr, items: [string, string][]) {
  const last = items.length - 1;
  return `<nav class="crumbs" aria-label="${esc(tr.t('Разделы'))}"><ol>${items
    .map(([name, url], i) => (i === last ? `<li aria-current="page">${esc(name)}</li>` : `<li><a href="${esc(url)}">${esc(name)}</a></li>`))
    .join('')}</ol></nav>`;
}

function page(f: Frame): string {
  const { lang, tr } = f;
  const url = SITE + f.path(lang);
  const alt = LANGS.map(l => `<link rel="alternate" hreflang="${l}" href="${SITE}${f.path(l)}" />`).join('\n  ');
  const langs = LANGS.map(l =>
    l === lang
      ? `<a href="${f.path(l)}" hreflang="${l}" lang="${l}" aria-current="true" title="${LANG_NAME[l]}">${LANG_LABEL[l]}</a>`
      : `<a href="${f.path(l)}" hreflang="${l}" lang="${l}" title="${LANG_NAME[l]}">${LANG_LABEL[l]}</a>`,
  ).join('');
  const img = f.image ? `\n  <meta property="og:image" content="${SITE}${esc(f.image)}" />` : '';
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${esc(f.title)}</title>
  <meta name="description" content="${esc(f.description)}" />
  <meta name="theme-color" content="#EEF0EE" />
  <link rel="canonical" href="${url}" />
  ${alt}
  <link rel="alternate" hreflang="x-default" href="${SITE}${f.path('ru')}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${esc(tr.t('ТОО «Энергоконструкция»'))}" />
  <meta property="og:locale" content="${OG_LOCALE[lang]}" />
  <meta property="og:title" content="${esc(f.title)}" />
  <meta property="og:description" content="${esc(f.description)}" />
  <meta property="og:url" content="${url}" />${img}
  <link rel="stylesheet" href="${f.assets.css}" />
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%231C2226'/%3E%3Cpath d='M11 28 16 4l5 24M12.5 20h7M13.5 14h5M8 12h16' stroke='%23F5C400' stroke-width='2' fill='none'/%3E%3C/svg%3E" />
  <script type="application/ld+json">${ldJson({ '@context': 'https://schema.org', '@graph': [...f.ld, organization(tr)] })}</script>
</head>
<body>
  <a class="skip" href="#main">${esc(tr.t('К содержанию'))}</a>
  <header class="ph">
    <a class="brand" href="${home(lang)}">
      <svg class="brand__mark" viewBox="0 0 32 32" aria-hidden="true"><path d="M11 29 16 3l5 26M12.4 21.5h7.2M13.6 15h4.8M7 12.5h18M9 12.5l2 3M23 12.5l-2 3"/></svg>
      <span class="brand__name">${lang === 'en' ? 'Energo<br />konstruktsiya' : 'Энерго<br />конструкция'}</span>
    </a>
    <nav class="ph__nav" aria-label="${esc(tr.t('Разделы'))}">
      <a href="${home(lang, '#catalog')}">${esc(tr.t('Каталог опор'))}</a>
      <a href="${home(lang, '#items')}">${esc(tr.t('Изделия'))}</a>
      <a href="${catalogPath(lang)}">${esc(tr.t('Весь каталог'))}</a>
      <a href="${home(lang, '#contacts')}">${esc(tr.t('Контакты'))}</a>
    </nav>
    <nav class="ph__lang" aria-label="${esc(tr.t('Язык страницы'))}">${langs}</nav>
    <a class="btn btn--signal ph__cta" href="${home(lang, '#request')}"><span>${esc(tr.t('Рассчитать поставку'))}</span></a>
  </header>
  <main id="main" class="pp">
${f.body}
  </main>
  <footer class="pf">
    <div>
      <p class="pf__name">${esc(tr.t('ТОО «Энергоконструкция»'))}</p>
      <p>${esc(tr.t(ADDRESS))}</p>
    </div>
    <div class="pf__rows">
      <p><span>${esc(tr.t('Телефон'))}</span><a href="tel:${PHONE}">${PHONE_SHOWN}</a></p>
      <p><span>${esc(tr.t('Директор'))}</span>${lang === 'en' ? 'A. V. Larionov' : 'Ларионов А.В.'}</p>
      <p><span>${esc(tr.t('БИН'))}</span>250840001017</p>
      <p><a href="${catalogPath(lang)}">${esc(tr.t('Весь каталог'))}</a></p>
      <p><a href="${esc(eltoLink(lang))}" target="_blank" rel="noopener">${esc(tr.t('Входит в группу компаний ELTO'))}</a></p>
    </div>
  </footer>
</body>
</html>
`;
}

const keysHtml = (keys: [string, string][]) =>
  keys.length ? `<div class="keys" style="--n:${keys.length}">${keys.map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>` : '';

const chips = (links: { href: string; label: string; here: boolean }[]) =>
  `<ul class="chips">${links
    .map(l => (l.here ? `<li><span aria-current="page">${esc(l.label)}</span></li>` : `<li><a href="${esc(l.href)}">${esc(l.label)}</a></li>`))
    .join('')}</ul>`;

function stepper<T>(tr: Tr, list: T[], at: number, href: (x: T) => string, label: (x: T) => string) {
  if (list.length < 2) return '';
  const prev = list[(at - 1 + list.length) % list.length];
  const next = list[(at + 1) % list.length];
  return `<nav class="pp__step" aria-label="${esc(tr.t('Разделы'))}">
      <a href="${esc(href(prev))}" rel="prev"><span>${esc(tr.t('Предыдущая'))}</span><b>${esc(label(prev))}</b></a>
      <p>${at + 1} / ${list.length}</p>
      <a href="${esc(href(next))}" rel="next"><span>${esc(tr.t('Следующая'))}</span><b>${esc(label(next))}</b></a>
    </nav>`;
}

const tail = (tr: Tr) => tr.t('Изготовление и поставка — ТОО «Энергоконструкция», Караганда. Цена по запросу.');
const sentence = (parts: string[]) => {
  const s = parts.filter(Boolean).join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) + '.' : '';
};

/* ───────────── a tower ───────────── */

function towerPage(cat: Catalog, lang: Lang, t: Tower, assets: Assets): string {
  const tr = translator(cat, lang);
  const kind = tr.t('Стальная опора ВЛ {kv} кВ', { kv: t.kv });
  const same = cat.towers.filter(x => x.kv === t.kv);
  const at = same.indexOf(t);
  const src = `/${t.orig ? t.orig.src : t.svg}`;
  const alt = t.orig
    ? tr.t('Монтажная схема опоры {mark} — лист типового проекта {series}', { mark: t.mark, series: t.orig.series })
    : tr.t('Чертёж опоры {mark} с размерами', { mark: t.mark });
  const cap = t.orig
    ? `<figcaption>${esc(tr.t('Оригинальный лист типового проекта {series}, {sheet}', { series: t.orig.series, sheet: t.orig.title.split(' ')[0] }))} <a href="${esc(src)}" target="_blank" rel="noopener">${esc(tr.t('Открыть лист целиком'))}</a></figcaption>`
    : '';
  const w = t.orig ? t.orig.w : t.draw.w;
  const h = t.orig ? t.orig.h : t.draw.h;
  const keys: [string, string][] = [
    [fmt(t.H), tr.t('Высота опоры H, м')],
    [t.mass == null ? '—' : t.mass.toLocaleString('ru-RU').replace(/ /g, ' '), tr.t('Масса с цинком, кг')],
    [fmt(t.L, 2), tr.t('Размер в осях фундамента L, м')],
  ];
  const specs = t.specs.map(s => `<tr><th scope="row">${esc(tr.td(s.label))}</th><td>${esc(tr.td(s.value))}</td></tr>`).join('');
  const trail: [string, string][] = [
    [tr.t('Главная'), home(lang)],
    [tr.t('Опоры ВЛ {kv} кВ', { kv: t.kv }), `${catalogPath(lang)}#kv-${t.kv}`],
    [t.mark, towerPath(lang, t.slug)],
  ];
  const description = [
    `${kind} ${t.mark}.`,
    sentence([
      tr.t('высота {v} м', { v: fmt(t.H) }),
      t.mass != null ? tr.t('масса {v} кг', { v: fmt(t.mass, 2) }) : '',
      t.project ? tr.t('типовой проект {v}', { v: t.project }) : '',
    ]),
    tail(tr),
  ].filter(Boolean).join(' ');
  const body = `    ${crumbsHtml(tr, trail)}
    <article class="pp__grid">
      <figure class="pp__draw${t.orig ? ' is-orig' : ''}">
        <span class="pp__bg" aria-hidden="true">${esc(t.mark)}</span>
        <img src="${esc(src)}" alt="${esc(alt)}" width="${Math.round(w)}" height="${Math.round(h)}" fetchpriority="high" decoding="async" />
        ${cap}
      </figure>
      <div class="pp__info">
        <h1><span class="pp__kind">${esc(kind)}</span> <span class="pp__mark">${esc(t.mark)}</span></h1>
        ${keysHtml(keys)}
        <h2 class="pp__h">${esc(tr.t('Характеристики'))}</h2>
        <table class="specs"><tbody>${specs}</tbody></table>
        <div class="pp__cta">
          <a class="btn btn--signal" href="${esc(requestLink(lang, t.mark, 'opora'))}"><span>${esc(tr.t('Запросить расчёт'))}</span></a>
          <a class="btn btn--line" href="${esc(home(lang, `#/opora/${t.slug}`))}"><span>${esc(tr.t('Посмотреть в интерактивном каталоге'))}</span></a>
        </div>
        <p class="pp__note">${esc(tr.t('Цена и сроки — по запросу: рассчитаем поставку под ваш объект.'))}</p>
      </div>
    </article>
    ${stepper(tr, same, at, x => towerPath(lang, x.slug), x => x.mark)}
    <section class="pp__more">
      <h2 class="pp__h">${esc(tr.t('Другие опоры {kv} кВ', { kv: t.kv }))}</h2>
      ${chips(same.map(x => ({ href: towerPath(lang, x.slug), label: x.mark, here: x === t })))}
    </section>`;
  const product = {
    '@type': 'Product', name: `${kind} ${t.mark}`, sku: t.mark, category: kind, description, url: SITE + towerPath(lang, t.slug),
    image: SITE + src, brand: { '@type': 'Brand', name: tr.t('Энергоконструкция') }, manufacturer: { '@id': `${SITE}/#org` },
    additionalProperty: t.specs.map(s => ({ '@type': 'PropertyValue', name: tr.td(s.label), value: tr.td(s.value) })),
  };
  return page({
    lang, tr, path: l => towerPath(l, t.slug), assets, body, description,
    title: `${t.mark} — ${kind} | ${tr.t('Энергоконструкция')}`,
    image: `/${t.svgTower}`,
    ld: [product, crumbsLd(trail)],
  });
}

/* ───────────── any other product ───────────── */

interface Entry { item: Item; group: Group; cat: Category }
const entries = (cat: Catalog): Entry[] => cat.categories.flatMap(c => c.groups.flatMap(group => group.items.map(item => ({ item, group, cat: c }))));

// as src/catalog/items.ts draws them
const drawSrc = (it: Item) => `/products/${it.draw}.${it.drawKind === 'sheet' || it.drawKind === 'photo' ? 'webp' : 'svg'}`;
const sheetName = (title: string) => title.split(/\s[—(]|\s-\s/)[0].trim().slice(0, 80);

function tableHtml(tr: Tr, rows: Cell[][]) {
  const [head, ...body] = rows;
  const cell = (c: Cell, tag: string) => `<${tag}${c.rs ? ` rowspan="${c.rs}"` : ''}${c.cs ? ` colspan="${c.cs}"` : ''}>${esc(tr.td(c.t))}</${tag}>`;
  return `<div class="ptable" tabindex="0"><table><thead><tr>${head.map(c => cell(c, 'th')).join('')}</tr></thead><tbody>${body
    .map(r => `<tr>${r.map(c => cell(c, 'td')).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

/** The product's own figures, as the main page's "passport" of a product without a drawing. */
function passport(tr: Tr, it: Item, group: string): [string, string][] {
  const rows: [string, string][] = [[tr.t('Группа'), tr.td(group)]];
  if (it.keys.mass != null) rows.push([tr.t('Масса'), `${num(it.keys.mass)} ${tr.t('кг')}`]);
  if (it.keys.H != null) rows.push([tr.t('Высота'), `${num(it.keys.H)} ${tr.t('м')}`]);
  if (it.keys.doc) rows.push([tr.t('Чертёж / альбом'), it.keys.doc]);
  return rows;
}

function caption(tr: Tr, it: Item) {
  if (!it.draw) return '';
  let s = it.drawKind === 'photo'
    ? tr.t('Иллюстрация: так выглядит изделие этого типа. Размеры и исполнение этой марки — в таблице или по запросу')
    : it.base
      ? tr.t('Лист опоры {base}: эта марка — та же опора на подставке', { base: it.base })
      : it.drawKind === 'sheet' && it.sheet
        ? tr.t('Лист типовой серии {series}', { series: it.sheet.series }) + (sheetName(it.sheet.title) ? ` — ${sheetName(tr.td(it.sheet.title))}` : '')
        : it.series
          ? tr.t('Схема серии: на ней одна из марок. Размеры этой марки — в таблице или по запросу')
          : '';
  s = esc(s);
  if (it.drawKind === 'sheet') s += ` <a href="${esc(drawSrc(it))}" target="_blank" rel="noopener">${esc(tr.t('Открыть лист целиком'))}</a>`;
  return s ? `<figcaption>${s}</figcaption>` : '';
}

function itemPage(cat: Catalog, lang: Lang, e: Entry, all: Entry[], assets: Assets): string {
  const tr = translator(cat, lang);
  const it = e.item;
  const name = tr.tName(it.name, it.mark);
  const catTitle = tr.td(e.cat.title);
  const groupTitle = tr.td(e.group.title);
  const same = all.filter(x => x.group === e.group);
  const at = same.indexOf(e);
  const keys: [string, string][] = [];
  if (it.keys.H != null) keys.push([num(it.keys.H), tr.t('Высота, м')]);
  if (it.keys.mass != null) keys.push([num(it.keys.mass), tr.t('Масса, кг')]);
  const figure = it.draw
    ? `<img src="${esc(drawSrc(it))}" alt="${esc(tr.t(it.drawKind === 'photo' ? 'Внешний вид: {name}' : 'Схема: {name}', { name }))}" fetchpriority="high" decoding="async" />
        ${caption(tr, it)}`
    : `<div class="pass"><span class="pass__k">${esc(tr.t('Паспорт изделия'))}</span><b>${esc(it.mark)}</b>${passport(tr, it, e.group.title)
        .map(([k, v]) => `<span class="pass__r"><span>${esc(k)}</span><span>${esc(v)}</span></span>`)
        .join('')}</div>`;
  const trail: [string, string][] = [
    [tr.t('Главная'), home(lang)],
    [catTitle, `${catalogPath(lang)}#${e.cat.id}`],
    [groupTitle, `${catalogPath(lang)}#${e.cat.id}-${e.group.id}`],
    [it.mark, itemPath(lang, it.slug)],
  ];
  const facts = sentence([
    it.keys.H != null ? tr.t('высота {v} м', { v: num(it.keys.H) }) : '',
    it.keys.mass != null ? tr.t('масса {v} кг', { v: num(it.keys.mass) }) : '',
    it.keys.doc ? tr.t('чертёж {v}', { v: it.keys.doc }) : '',
  ]);
  const note = tr.td(it.note);
  const description = [`${name} — ${groupTitle}.`, facts || (note ? `${note.slice(0, 140).replace(/\s+\S*$/, '')}…` : ''), tail(tr)].filter(Boolean).join(' ');
  const h1 = name === it.mark ? `<span class="pp__mark">${esc(it.mark)}</span>` : `<span class="pp__mark">${esc(it.mark)}</span> <span class="pp__name">${esc(name)}</span>`;
  const body = `    ${crumbsHtml(tr, trail)}
    <article class="pp__grid">
      <figure class="pp__draw${it.drawKind === 'sheet' ? ' is-orig' : ''}${it.draw ? '' : ' is-none'}">
        <span class="pp__bg" aria-hidden="true">${esc(it.mark)}</span>
        ${figure}
      </figure>
      <div class="pp__info">
        <p class="pp__kind">${esc(catTitle)} · ${esc(groupTitle)}</p>
        <h1>${h1}</h1>
        ${keysHtml(keys)}
        ${note ? `<p class="pp__text">${esc(note)}</p>` : ''}
        ${it.tables.length ? `<h2 class="pp__h">${esc(tr.t('Состав и размеры'))}</h2>${it.tables.map(x => tableHtml(tr, x)).join('')}` : ''}
        <div class="pp__cta">
          <a class="btn btn--signal" href="${esc(requestLink(lang, it.mark, 'izdelie'))}"><span>${esc(tr.t('Запросить расчёт'))}</span></a>
          <a class="btn btn--line" href="${esc(home(lang, `#/izdelie/${it.slug}`))}"><span>${esc(tr.t('Посмотреть в интерактивном каталоге'))}</span></a>
        </div>
        <p class="pp__note">${esc(tr.t('Цена и сроки — по запросу: рассчитаем поставку под ваш объект.'))}</p>
      </div>
    </article>
    ${stepper(tr, same, at, x => itemPath(lang, x.item.slug), x => x.item.mark)}
    ${same.length > 1 ? `<section class="pp__more">
      <h2 class="pp__h">${esc(tr.t('Другие изделия серии'))} · ${esc(groupTitle)}</h2>
      ${chips(same.map(x => ({ href: itemPath(lang, x.item.slug), label: x.item.mark, here: x === e })))}
    </section>` : ''}`;
  const props: { name: string; value: string }[] = [];
  if (it.keys.H != null) props.push({ name: tr.t('Высота, м'), value: num(it.keys.H) });
  if (it.keys.mass != null) props.push({ name: tr.t('Масса, кг'), value: num(it.keys.mass) });
  if (it.keys.doc) props.push({ name: tr.t('Чертёж / альбом'), value: it.keys.doc });
  const image = it.draw ? `/products/${it.draw}-s.webp` : undefined;
  const product = {
    '@type': 'Product', name, sku: it.mark, category: `${catTitle} / ${groupTitle}`, description, url: SITE + itemPath(lang, it.slug),
    ...(it.draw ? { image: SITE + drawSrc(it) } : {}),
    brand: { '@type': 'Brand', name: tr.t('Энергоконструкция') }, manufacturer: { '@id': `${SITE}/#org` },
    ...(props.length ? { additionalProperty: props.map(p => ({ '@type': 'PropertyValue', ...p })) } : {}),
  };
  return page({
    lang, tr, path: l => itemPath(l, it.slug), assets, body, description, image,
    title: `${name === it.mark ? `${it.mark} — ${groupTitle}` : name} | ${tr.t('Энергоконструкция')}`,
    ld: [product, crumbsLd(trail)],
  });
}

/* ───────────── the whole catalogue as links ───────────── */

function catalogPage(cat: Catalog, lang: Lang, all: Entry[], assets: Assets): string {
  const tr = translator(cat, lang);
  const n = cat.towers.length + all.length;
  const title = tr.t('Каталог опор ЛЭП и металлоконструкций — {n} изделий', { n });
  const description = tr.t('Полный список: {towers} стальных опор ВЛ 35–500 кВ и {items} изделий — прожекторные мачты, молниеотводы, порталы ОРУ, металлоконструкции 0,4–35 кВ. У каждого своя страница с чертежом и характеристиками.', { towers: cat.towers.length, items: all.length });
  const kvs = [...new Set(cat.towers.map(t => t.kv))].sort((a, b) => a - b);
  const toc = [
    ...kvs.map(kv => [`#kv-${kv}`, tr.t('Опоры ВЛ {kv} кВ', { kv })]),
    ...cat.categories.map(c => [`#${c.id}`, tr.td(c.title)]),
  ].map(([h, l]) => `<li><a href="${h}">${esc(l)}</a></li>`).join('');
  const towers = kvs.map(kv => {
    const list = cat.towers.filter(t => t.kv === kv);
    return `<section class="kat__sec" id="kv-${kv}">
      <h2 class="kat__h">${esc(tr.t('Опоры ВЛ {kv} кВ', { kv }))}<sup>${list.length}</sup></h2>
      <ul class="kat__list">${list
        .map(t => `<li><a href="${towerPath(lang, t.slug)}"><b>${esc(t.mark)}</b><span>H ${fmt(t.H)} ${esc(tr.t('м'))}${t.project ? ` · ${esc(t.project)}` : ''}</span></a></li>`)
        .join('')}</ul>
    </section>`;
  }).join('\n');
  const items = cat.categories.map(c => `<section class="kat__sec" id="${c.id}">
      <h2 class="kat__h">${esc(tr.td(c.title))}<sup>${c.groups.reduce((s, g) => s + g.items.length, 0)}</sup></h2>
      ${c.groups.map(g => `<div class="kat__group" id="${c.id}-${g.id}">
        <h3>${esc(tr.td(g.title))}</h3>
        ${chips(g.items.map(it => ({ href: itemPath(lang, it.slug), label: it.mark, here: false })))}
      </div>`).join('\n      ')}
    </section>`).join('\n');
  const trail: [string, string][] = [[tr.t('Главная'), home(lang)], [tr.t('Весь каталог'), catalogPath(lang)]];
  const body = `    ${crumbsHtml(tr, trail)}
    <header class="kat__head">
      <h1>${esc(title)}</h1>
      <p>${esc(description)}</p>
      <nav aria-label="${esc(tr.t('Разделы'))}"><ul class="kat__toc">${toc}</ul></nav>
    </header>
    <div class="kat__part">
      <h2 class="kat__part-h">${esc(tr.t('Стальные опоры ВЛ'))}</h2>
${towers}
    </div>
    <div class="kat__part">
      <h2 class="kat__part-h">${esc(tr.t('Изделия'))}</h2>
${items}
    </div>`;
  return page({
    lang, tr, path: catalogPath, assets, body, description, title: `${title} | ${tr.t('Энергоконструкция')}`,
    ld: [{ '@type': 'CollectionPage', name: title, description, url: SITE + catalogPath(lang) }, crumbsLd(trail)],
  });
}

/* ───────────── everything at once ───────────── */

/** The stylesheet of the pages and its address (a content hash in the query, so a new one is fetched). */
export function stylesheet(root: URL) {
  const css = readFileSync(new URL('pages/page.css', root), 'utf8');
  const v = createHash('sha256').update(css).digest('hex').slice(0, 10);
  return { css, href: `/p/page.css?v=${v}` };
}

/** Fonts of the pages: the same faces as the main page (Geologica, IBM Plex Mono), Cyrillic and Latin. */
export function fonts(root: URL): { css: string; files: { name: string; from: URL }[] } {
  const sets = [
    { pkg: 'node_modules/@fontsource-variable/geologica/', css: 'shrp.css' },
    { pkg: 'node_modules/@fontsource/ibm-plex-mono/', css: '400.css' },
  ];
  const keep = /-(cyrillic|cyrillic-ext|latin|latin-ext)-[\w-]+\.woff2$/;
  const files: { name: string; from: URL }[] = [];
  let out = '';
  for (const s of sets) {
    const base = new URL(s.pkg, root);
    const src = readFileSync(new URL(s.css, base), 'utf8');
    for (const block of src.match(/@font-face\s*{[^}]*}/g) ?? []) {
      const m = block.match(/url\(\.\/files\/([\w-]+\.woff2)\)/);
      if (!m || !keep.test(m[1])) continue;
      files.push({ name: m[1], from: new URL(`files/${m[1]}`, base) });
      // the woff fallback is dropped: every browser the site supports reads woff2
      out += block.replace(/src:[^;]*;/, `src: url(/p/fonts/${m[1]}) format('woff2');`) + '\n';
    }
  }
  return { css: out, files };
}

export interface Built { pages: Map<string, string>; sitemap: string }

/** Every page, by its address (/opora/p110-5, /kk/katalog…), and the sitemap of the whole site. */
export function buildPages(cat: Catalog, assets: Assets): Built {
  const all = entries(cat);
  const pages = new Map<string, string>();
  for (const lang of LANGS) {
    pages.set(catalogPath(lang), catalogPage(cat, lang, all, assets));
    for (const t of cat.towers) pages.set(towerPath(lang, t.slug), towerPage(cat, lang, t, assets));
    for (const e of all) pages.set(itemPath(lang, e.item.slug), itemPage(cat, lang, e, all, assets));
  }
  const group = (path: (l: Lang) => string) =>
    LANGS.map(l => `  <url><loc>${SITE}${path(l)}</loc>${LANGS.map(a => `<xhtml:link rel="alternate" hreflang="${a}" href="${SITE}${path(a)}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${path('ru')}"/></url>`).join('\n');
  const urls = [
    `  <url><loc>${SITE}/</loc><changefreq>monthly</changefreq></url>`,
    group(catalogPath),
    ...cat.towers.map(t => group(l => towerPath(l, t.slug))),
    ...all.map(e => group(l => itemPath(l, e.item.slug))),
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
  return { pages, sitemap };
}
