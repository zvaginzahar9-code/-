import { walkText } from './dom';

/**
 * The site in Russian, Kazakh and English. Russian is the original: the page, the code and the
 * catalogue are written in it, and the dictionaries map a Russian fragment to its translation.
 *
 * - ui.<lang>.json: the page and the interface (labels, buttons, messages), written by hand;
 * - public/i18n/data.<lang>.json: the catalogue (names, tables, descriptions), loaded with it.
 *
 * Product marks (П110-2, ТМ-56) stay as they are in every language: they are the names the
 * drawings, the albums and the buyers use. Whatever a dictionary lacks is shown in Russian.
 */
export type SiteLang = 'ru' | 'kk' | 'en';
export const SITE_LANGS: SiteLang[] = ['ru', 'kk', 'en'];
export const LANG_LABEL: Record<SiteLang, string> = { ru: 'RU', kk: 'KZ', en: 'EN' };
export const LANG_NAME: Record<SiteLang, string> = { ru: 'Русский', kk: 'Қазақша', en: 'English' };
const KEY = 'lang';

const isLang = (v: string | null | undefined): v is SiteLang => !!v && (SITE_LANGS as string[]).includes(v);

/** ?lang= in the address wins (a shared link opens in its language), then the visitor's last choice. */
function pick(): SiteLang {
  if (typeof location === 'undefined') return 'ru';
  const q = new URLSearchParams(location.search).get('lang');
  if (isLang(q)) {
    try { localStorage.setItem(KEY, q); } catch { /* private mode */ }
    return q;
  }
  try {
    const saved = localStorage.getItem(KEY);
    if (isLang(saved)) return saved;
  } catch { /* storage blocked */ }
  return 'ru';
}

export const lang: SiteLang = pick();

let ui: Record<string, string> = {};
let data: Record<string, string> = {};

const norm = (s: string) => s.replace(/[  \s]+/g, ' ').replace(/­/g, '').trim();

/** Interface text in the page's language. `{name}` in the text is filled from `vars`. */
export function t(ru: string, vars?: Record<string, string | number>): string {
  let s = lang === 'ru' ? ru : (ui[ru] ?? ui[norm(ru)] ?? ru);
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return s;
}

/** Marks a string for translation where it is defined (a table of messages); t() translates it where it is shown. */
export const tk = (ru: string) => ru;

/** Catalogue text (a name, a table cell, a description) in the page's language. */
export function td(ru: string): string;
export function td(ru: string | null | undefined): string | null | undefined;
export function td(ru: string | null | undefined) {
  if (lang === 'ru' || !ru) return ru;
  return data[ru] ?? data[norm(ru)] ?? ui[ru] ?? ru;
}

/**
 * A product name: "Траверса ТМ-56" is translated through its pattern "Траверса {M}", so a thousand
 * names need a hundred translations and the mark is never touched by a translator.
 */
export function tName(name: string, mark?: string | null): string {
  if (lang === 'ru' || !name) return name;
  const whole = data[name];
  if (whole) return whole;
  if (mark && name.includes(mark)) {
    const pattern = data[name.replace(mark, '{M}')];
    if (pattern) return pattern.replace('{M}', mark);
  }
  return name;
}

let uiReady: Promise<void> | null = null;
/** The interface dictionary; resolves at once for Russian. */
export function loadUi(): Promise<void> {
  if (lang === 'ru') return Promise.resolve();
  return (uiReady ??= (lang === 'kk' ? import('./ui.kk.json') : import('./ui.en.json')).then(m => {
    ui = m.default as Record<string, string>;
  }));
}

let dataReady: Promise<void> | null = null;
/** The catalogue dictionary, fetched when the catalogue is; resolves at once for Russian. */
export function loadData(): Promise<void> {
  if (lang === 'ru') return Promise.resolve();
  return (dataReady ??= fetch(`${import.meta.env.BASE_URL}i18n/data.${lang}.json`)
    .then(r => (r.ok ? r.json() : {}))
    .then((d: Record<string, string>) => {
      data = d;
    })
    .catch(() => {
      dataReady = null; // shown in Russian now, tried again with the next section
    }));
}

/** Swaps the Russian text of `root` for the dictionary's. Text without a translation stays. */
export function translateDom(root: Element = document.documentElement) {
  if (lang === 'ru') return;
  walkText(
    root,
    (el, key) => {
      if (key.startsWith('#text:')) {
        const want = key.slice(6);
        const tr = ui[want];
        if (!tr) return;
        for (const n of el.childNodes) if (n.nodeType === 3 && norm(n.textContent ?? '') === want) n.textContent = ` ${tr} `;
        return;
      }
      const tr = ui[key];
      if (tr !== undefined) el.innerHTML = tr;
    },
    (el, name, key) => {
      const tr = ui[key];
      if (tr !== undefined) el.setAttribute(name, tr);
    },
  );
}

/** Opens the page in another language: the same place, the same product. */
export function switchLang(to: SiteLang) {
  if (to === lang) return;
  try { localStorage.setItem(KEY, to); } catch { /* the address carries it */ }
  const url = new URL(location.href);
  if (to === 'ru') url.searchParams.delete('lang');
  else url.searchParams.set('lang', to);
  // the scroll position comes back after the reload
  try { sessionStorage.setItem('lang-scroll', String(window.scrollY)); } catch { /* fine */ }
  location.replace(url.toString());
}
