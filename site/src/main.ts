import './styles/main.css';
import { initSmooth, ScrollTrigger } from './core/smooth';
import { initHero } from './hero/hero';
import { initWires } from './ui/wires';
import { initHeader, initCursor, initWords, initCounters, initSynergy, initFilm, initProducts } from './ui/sections';
import { initZinc } from './ui/zinc';
import { initForm, prefillRequest } from './ui/form';
import { initSeason } from './season/season';
import { $, whenNear } from './core/env';
import { scrollToEl } from './core/smooth';
import { initAssistant } from './assistant/launcher';
import { lang, loadData, loadUi, switchLang, t, translateDom, type SiteLang } from './i18n/i18n';

document.documentElement.classList.remove('no-js');
const hash = location.hash;

/** The language switch: the current language is pressed; another one reopens the page in it. */
function initLang() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-lang-btn]')) {
    const to = b.dataset.langBtn as SiteLang;
    b.setAttribute('aria-pressed', String(to === lang));
    b.addEventListener('click', () => switchLang(to));
  }
  // links to the product pages lead to the page in the visitor's language
  if (lang !== 'ru') for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-lp]')) a.href = `/${lang}${a.dataset.lp}`;
  // the ELTO site (the parent company) in the same language
  if (lang !== 'ru') for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-elto]')) a.href = a.href.replace('/ru?', `/${lang}?`);
}

/**
 * "Запросить расчёт" on a product page links here as /?request=<mark>&kind=opora#request: the
 * mark goes into the request form, the address is cleaned and the page is taken to the form.
 */
function requestFromLink() {
  const q = new URLSearchParams(location.search);
  const raw = q.get('request');
  if (raw == null) return;
  const kind = q.get('kind');
  q.delete('request');
  q.delete('kind');
  history.replaceState(history.state, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
  const mark = raw.replace(/[^\p{L}\p{N} .,+\-/()]/gu, '').trim().slice(0, 60);
  if (!mark) return;
  prefillRequest([mark], kind === 'izdelie' ? t('Изделия') : t('Опоры'));
  const go = () => scrollToEl('#request');
  if (document.readyState === 'complete') requestAnimationFrame(go);
  else window.addEventListener('load', () => requestAnimationFrame(go), { once: true });
}

async function start() {
  if (lang !== 'ru') {
    // the page text is swapped before anything splits it into words or counts its numbers
    await loadUi().catch(() => undefined);
    translateDom();
    document.documentElement.classList.remove('i18n-wait');
  }
  initLang();
  boot();
  // after a language switch the visitor is put back where they were
  try {
    const y = Number(sessionStorage.getItem('lang-scroll'));
    sessionStorage.removeItem('lang-scroll');
    if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y));
  } catch { /* storage blocked */ }
}

function boot() {

  initSmooth();
  initHeader();
  initHero();
  initWords();
  initCounters();
  initSynergy();
  initFilm();
  initProducts();
  // heavier sections are built when they approach the viewport
  whenNear($('[data-zinc]')!, initZinc, '600px');
  let catalog: Promise<void> | null = null;
  const loadCatalog = (h = '') =>
    (catalog ??= Promise.all([import('./catalog'), loadData()])
      .then(([m]) => m.boot(h))
      .catch(e => {
        catalog = null; // a failed chunk load can be retried
        throw e;
      }));
  // a shared link to a tower loads the catalogue right away; otherwise when it gets close
  if (hash.startsWith('#/opora/')) loadCatalog(hash);
  else whenNear($('[data-catalog]')!, () => loadCatalog(), '900px');
  // a tower link followed before the catalogue chunk has loaded
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/opora/') && !catalog) loadCatalog(location.hash);
  });
  // products beyond the towers (masts, portals, hardware…): their own chunk with their data
  let items: Promise<void> | null = null;
  const loadItems = (h = '') =>
    (items ??= Promise.all([import('./catalog/items'), loadData()])
      .then(([m]) => {
        m.initItems();
        m.openItemFromLocation(h);
      })
      .catch(e => {
        items = null;
        throw e;
      }));
  if (hash.startsWith('#/izdelie/')) loadItems(hash);
  else whenNear($('[data-items]')!, () => loadItems(), '900px');
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/izdelie/') && !items) loadItems(location.hash);
  });
  whenNear($('[data-exp]')!, () => import('./ui/map').then(m => m.initMap()), '600px');
  initForm();
  requestFromLink();
  initWires();
  initCursor();
  initSeason();
  initAssistant(() => loadCatalog(), () => loadItems());

  // layout settles after fonts load; recompute trigger positions once
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
  window.addEventListener('load', () => ScrollTrigger.refresh());
}

start();
