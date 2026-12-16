import { scrollToEl } from '../core/smooth';
import { $ } from '../core/env';
import { SECTIONS, VOLTAGES, type InquiryDraft, type UiAction } from './protocol';
import { t, td, tk, tName } from '../i18n/i18n';

/**
 * Executes the page commands the assistant asks for. Every command arrives already
 * validated by the server; here it is carried out through the site's own controls and
 * the real outcome is reported back, so the chat never claims an action that did not happen.
 */

export interface ActionContext {
  /** loads the catalogue chunk (lineup, sheet, comparison) if it is not on the page yet */
  loadCatalog(): Promise<void>;
  /** loads the «Изделия» section chunk */
  loadItems(): Promise<void>;
  /** gets the panel out of the way so the visitor sees the page */
  minimize(): void;
  /** true on layouts where the panel covers the page */
  covers(): boolean;
  /** the left edge of the open panel on screen, or null when it is closed */
  panelLeft(): number | null;
  /** the voice mode is on: closing the panel would cut the spoken answer off */
  voiceMode(): boolean;
}

export interface ActionResult {
  ok: boolean;
  /** what happened, for the chip in the chat and for the model's next turn */
  label: string;
}

const SECTION_LABEL = { top: tk('начало страницы'), production: tk('раздел «Производство»'), catalog: tk('каталог опор'), items: tk('раздел «Изделия»'), experience: tk('раздел «Опыт»'), request: tk('форма заявки'), contacts: tk('контакты') } as const;

const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()));

/** the element a `spot` action points at; only the site's own generated addresses get this far */
function spotTarget(action: Extract<UiAction, { kind: 'spot' }>): HTMLElement | null {
  if (!/^[\w-]+$/.test(action.anchor) || (action.sel !== null && !/^[\w.\- >]+$/.test(action.sel))) return null;
  const a = document.getElementById(action.anchor);
  const root = a?.closest<HTMLElement>('section, footer') ?? a;
  if (!root) return null;
  if (action.sel === null) return root;
  const found = root.querySelectorAll<HTMLElement>(action.sel)[action.n];
  // a heading or a line of a card is shown with its card ("Качество и безопасность" with its text)
  return found ? (found.closest<HTMLElement>('article, li, dl > div') ?? found) : null;
}
/** how long the mark stays on the found place, ms (assistant.css animates it out) */
const SPOT_MS = 3200;
let spotTimer = 0;
let settleTimer = 0;

/**
 * Scrolls to `el`, then calls `arrived` once it is on screen. The catalogues load as the page
 * passes them and the page grows by thousands of pixels mid-scroll, so a scroll aimed at the
 * footer stops short: while the element is not where it was sent, the scroll is renewed.
 */
function bringIntoView(el: HTMLElement, offset: number, arrived: () => void) {
  scrollToEl(el, offset);
  clearTimeout(settleTimer);
  const POLL = 250;
  const started = performance.now();
  const check = (n: number) => {
    settleTimer = window.setTimeout(() => {
      const top = el.getBoundingClientRect().top;
      const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
      // there (or as far as the page goes), or long enough: mark it where it is
      if (Math.abs(top + offset) <= 120 || (atBottom && top < innerHeight - 40) || performance.now() - started > 7000) return arrived();
      if (n % 3 === 2) scrollToEl(el, offset); // the page grew under the scroll: aim again
      check(n + 1);
    }, POLL);
  };
  check(0);
}

export function describe(action: UiAction): string {
  switch (action.kind) {
    case 'open_tower':
      return t('Чертёжный лист {mark}', { mark: action.mark });
    case 'open_item':
      return t('Лист изделия {mark}', { mark: action.mark });
    case 'section':
      return t('Переход: {section}', { section: t(SECTION_LABEL[action.section]) });
    case 'filter':
      return t('Каталог: {what}', { what: [action.kv ? `${action.kv} ${t('кВ')}` : t('все классы'), action.query ? `«${action.query}»` : '', action.view === 'table' ? t('таблица') : action.view === 'line' ? t('линейка') : ''].filter(Boolean).join(', ') });
    case 'compare':
      return t('Сравнение: {marks}', { marks: action.marks.join(', ') });
    case 'items':
      return t('Изделия: {what}', { what: action.label.split(' · ').map(s => td(s)).join(' · ') });
    case 'spot': {
      // the text as it stands on the page, in the visitor's language
      const el = spotTarget(action);
      const shown = (el?.querySelector('h1, h2, h3') ?? el)?.textContent?.replace(/\s+/g, ' ').trim() || action.label;
      return t('На странице: {what}', { what: shown.length > 60 ? `${shown.slice(0, 58)}…` : shown });
    }
  }
}

export async function perform(action: UiAction, ctx: ActionContext): Promise<ActionResult> {
  const label = describe(action);
  try {
    switch (action.kind) {
      case 'section': {
        // the server validates these too; nothing outside the known lists reaches a selector
        const target = SECTIONS.includes(action.section) ? $(`#${action.section}`) : null;
        if (!target) return { ok: false, label };
        if (ctx.covers()) ctx.minimize();
        scrollToEl(target);
        return { ok: true, label };
      }
      case 'open_tower': {
        await ctx.loadCatalog();
        const [{ openSheet }, { lineupNode }, { bySlug }] = await Promise.all([import('../catalog/sheet'), import('../catalog/catalog'), import('../catalog/data')]);
        if (!bySlug.has(action.slug)) return { ok: false, label };
        ctx.minimize();
        const cmp = $('[data-cmp]');
        if (cmp && !cmp.hidden) $<HTMLButtonElement>('[data-cmp-close]')?.click();
        openSheet(action.slug, lineupNode(action.slug)?.querySelector('img') ?? null);
        await nextFrame();
        const sheet = $('[data-sheet]');
        return { ok: !!sheet && !sheet.hidden && $('[data-sheet-mark]')?.textContent === action.mark, label };
      }
      case 'open_item': {
        await ctx.loadItems();
        const { openItem, itemBySlug } = await import('../catalog/items');
        if (!itemBySlug.has(action.slug)) return { ok: false, label };
        ctx.minimize();
        openItem(action.slug, null);
        await nextFrame();
        const sheet = $('[data-isheet]');
        return { ok: !!sheet && !sheet.hidden, label };
      }
      case 'filter': {
        if (action.kv !== null && !VOLTAGES.includes(action.kv as (typeof VOLTAGES)[number])) return { ok: false, label };
        if (action.view !== null && action.view !== 'line' && action.view !== 'table') return { ok: false, label };
        await ctx.loadCatalog();
        const root = $('[data-catalog]');
        const kvBtn = root && $<HTMLButtonElement>(`[data-kv-btn="${action.kv ?? 0}"]`, root);
        const search = root && $<HTMLInputElement>('[data-search]', root);
        if (!root || !kvBtn || !search) return { ok: false, label };
        if (ctx.covers()) ctx.minimize();
        if (action.view) $<HTMLButtonElement>(`[data-view="${action.view}"]`, root)?.click();
        if (kvBtn.getAttribute('aria-selected') !== 'true') kvBtn.click();
        const q = action.query ?? '';
        if (search.value !== q) {
          search.value = q;
          search.dispatchEvent(new Event('input', { bubbles: true }));
        }
        scrollToEl(root);
        return { ok: true, label };
      }
      case 'items': {
        await ctx.loadItems();
        const { showItems } = await import('../catalog/items');
        // the catalogue's own titles are translated by its dictionary, which comes with the section
        const named = describe(action);
        if (!(await showItems(action.cat, action.group))) return { ok: false, label: named };
        if (ctx.covers()) ctx.minimize();
        scrollToEl('#items');
        return { ok: true, label: named };
      }
      case 'spot': {
        const el = spotTarget(action);
        if (!el) return { ok: false, label };
        // the place must not end up under the panel: on a wide screen the panel stands over the page's right side
        const left = ctx.panelLeft();
        // (in the voice mode the panel stays: closing it would stop the answer being read out)
        if (!ctx.voiceMode() && (ctx.covers() || (action.sel !== null && left !== null && el.getBoundingClientRect().right > left - 12))) ctx.minimize();
        // a block is brought to the upper third of the screen, a whole section to its top
        document.querySelectorAll('.asst-spot').forEach(x => x.classList.remove('asst-spot'));
        clearTimeout(spotTimer);
        // the mark goes on when the place is on screen: a long scroll would otherwise use it up on the way
        bringIntoView(el, action.sel === null ? -60 : -Math.round(innerHeight * 0.3), () => {
          void el.offsetWidth; // restart the animation when the same place is shown again
          el.classList.add('asst-spot');
          spotTimer = window.setTimeout(() => el.classList.remove('asst-spot'), SPOT_MS);
        });
        return { ok: true, label };
      }
      case 'compare': {
        await ctx.loadCatalog();
        const [{ compareSet, toggleCompare }, { bySlug }] = await Promise.all([import('../catalog/compare'), import('../catalog/data')]);
        if (action.slugs.length < 2 || !action.slugs.every(s => bySlug.has(s))) return { ok: false, label };
        const sheet = $('[data-sheet]');
        if (sheet && !sheet.hidden) {
          $<HTMLButtonElement>('[data-sheet-close]')?.click();
          // the sheet releases the scroll lock and focus when its closing animation ends: wait for that
          for (let i = 0; i < 40 && !sheet.hidden; i++) await new Promise(r => setTimeout(r, 50));
          if (!sheet.hidden) return { ok: false, label };
        }
        $<HTMLButtonElement>('[data-compare-clear]')?.click();
        for (const slug of action.slugs) toggleCompare(slug);
        if (compareSet.size !== action.slugs.length) return { ok: false, label };
        ctx.minimize();
        $<HTMLButtonElement>('[data-compare-open]')?.click();
        await nextFrame();
        const box = $('[data-cmp]');
        return { ok: !!box && !box.hidden, label };
      }
    }
  } catch {
    return { ok: false, label };
  }
}

const qty = (q: number | null, unit?: string | null) => (q == null ? `${t('количество')}: ` : `${q.toLocaleString('ru-RU')} ${t(unit ?? 'шт')}.`);
export const draftText = (draft: InquiryDraft) =>
  [...draft.items.map(i => `${i.name ? tName(i.name, i.mark) : t('Опора {mark}', { mark: i.mark })} — ${qty(i.quantity, i.unit)}`), draft.note ?? ''].filter(Boolean).join('\n');

/**
 * Puts a confirmed draft into the site's request form. This only fills the message field:
 * the visitor still enters their contacts and presses «Отправить запрос» themselves.
 */
export const applyDraft = (draft: InquiryDraft, ctx: ActionContext): boolean => fillForm(draftText(draft), ctx);

/** Adds `text` to the message field of the site's request form and takes the visitor there. */
export function fillForm(text: string, ctx: ActionContext): boolean {
  const field = $<HTMLTextAreaElement>('[data-form-message]');
  const form = $<HTMLFormElement>('[data-form]');
  if (!field || !form) return false;
  form.dataset.source = 'assistant';
  if (!field.value.includes(text)) field.value = field.value.trim() ? `${field.value.trim()}\n${text}` : text;
  ctx.minimize();
  scrollToEl('#request');
  // focus the first contact field once the scroll has had time to start
  setTimeout(() => (form.elements.namedItem('name') as HTMLInputElement | null)?.focus({ preventScroll: true }), 900);
  return true;
}
