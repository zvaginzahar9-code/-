import { fmt } from '../core/env';
import type { CompareRow, GoodCard, GoodDetails, InquiryDraft, MatchKind, ProductCard, ProductDetails, SpecLine } from './protocol';
import { lang, t, td, tk, tName } from '../i18n/i18n';

/** Markup for the rich blocks inside an answer. All values come from catalogue records. */

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const ICON = {
  send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.5 6l6 6-6 6"/></svg>',
  clip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 7.5l-6.8 6.8a2 2 0 0 0 2.8 2.8l7.4-7.4a4 4 0 0 0-5.7-5.7L5.8 11.4a6 6 0 0 0 8.5 8.5L20 14.2"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3.5" width="6" height="11"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>',
  keyboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6.5" width="18" height="11"/><path d="M7 10.5h.01M11 10.5h.01M15 10.5h.01M8 14h8"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  min: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6 6 6-6M12 3v17"/></svg>',
  fresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11"/><path d="M15.5 8.5v-4h-11v11h4"/></svg>',
  ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  fail: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg>',
};

const mass = (m: number | null) => (m == null ? null : `${m.toLocaleString('ru-RU')} ${t('кг')}`);
const metres = (v: number | null, digits = 1) => (v == null ? null : `${fmt(v, digits)} ${t('м')}`);
const cell = (v: string | null) => (v == null ? `<dd class="is-none">${t('нет данных')}</dd>` : `<dd>${esc(td(v))}</dd>`);

export function productCard(p: ProductCard | ProductDetails, selected: boolean): string {
  const specs = 'specs' in p ? p.specs.filter(s => s.label !== 'Наименование изделия') : null;
  return `
<article class="pc" data-slug="${esc(p.slug)}" data-mark="${esc(p.mark)}">
  <button class="pc__draw" type="button" data-pc-open tabindex="-1" aria-label="${esc(t('Открыть чертёжный лист опоры {mark}', { mark: p.mark }))}">
    <img src="${esc(p.image)}" alt="" loading="lazy" decoding="async">
  </button>
  <div class="pc__body">
    <p class="pc__kv">${esc(t('Стальная опора ВЛ {kv} кВ', { kv: p.kv }))}</p>
    <h3 class="pc__mark">${esc(p.mark)}</h3>
    <dl class="pc__keys">
      <div><dt>Высота H</dt>${cell(metres(p.H))}</div>
      <div><dt>Масса с цинком</dt>${cell(mass(p.mass))}</div>
      <div><dt>База L</dt>${cell(metres(p.L, 2))}</div>
    </dl>
    ${p.note ? `<p class="pc__note">${esc(p.note)}</p>` : ''}
    ${specs ? '' : `<p class="pc__meta">${[p.wire ? `${t('Провод')}: ${esc(td(p.wire))}` : '', p.project ? esc(t('Типовой проект {project}', { project: p.project })) : t('Типовой проект в каталоге не указан')].filter(Boolean).join(' · ')}</p>`}
  </div>
  ${specs ? `<table class="pc__specs"><tbody>${specs.map(s => `<tr><th scope="row">${esc(td(s.label))}</th><td>${esc(td(s.value))}</td></tr>`).join('')}</tbody></table>` : ''}
  <div class="pc__acts pc__foot">
    <button type="button" class="chip chip--solid" data-pc-open aria-label="${esc(t('Чертёж {mark}', { mark: p.mark }))}">${t('Чертёж')} ${ICON.arrow}</button>
    <button type="button" class="chip" data-pc-compare aria-pressed="${selected}" aria-label="${esc(t('Сравнить {mark}', { mark: p.mark }))}">${t('Сравнить')}</button>
    <button type="button" class="chip" data-pc-inquiry aria-label="${esc(t('В заявку {mark}', { mark: p.mark }))}">${t('В заявку')}</button>
  </div>
</article>`;
}

export function productList(items: ProductCard[], total: number, selected: (slug: string) => boolean): string {
  if (!items.length) {
    return `<div class="empty"><p class="empty__t">${t('В каталоге ничего не найдено')}</p><p>${t('По этим условиям опор нет. Попробуйте изменить класс напряжения, высоту или марку.')}</p></div>`;
  }
  const more = total > items.length ? `<p class="plist-more">${t('Показано {n} из {total} подходящих. Уточните запрос или откройте каталог на странице.', { n: items.length, total })}</p>` : '';
  return `<div class="pcs">${items.map(p => productCard(p, selected(p.slug))).join('')}</div>${more}`;
}

const MATCH_LABEL: Record<MatchKind, string> = { exact: '', family: tk('из семейства'), fuzzy: tk('похожая марка'), words: tk('по названию') };

/** A product of any kind: picture, mark, name, section, the figures the catalogue gives, actions. */
export function goodCard(g: (GoodCard & { match?: MatchKind }) | GoodDetails): string {
  const specs = 'specs' in g ? g.specs : null;
  const facts = [g.mass != null ? t('Масса {m} кг', { m: g.mass.toLocaleString('ru-RU') }) : '', g.H != null ? t('Высота {h} м', { h: fmt(g.H) }) : '', g.doc ? esc(t('Чертёж / серия {doc}', { doc: g.doc })) : ''].filter(Boolean).join(' · ');
  const match = 'match' in g && g.match ? t(MATCH_LABEL[g.match]) : '';
  return `
<article class="pc gc" data-slug="${esc(g.slug)}" data-mark="${esc(g.mark)}" data-kind="${g.kind}" data-name="${esc(g.name)}">
  <button class="pc__draw" type="button" data-gc-open tabindex="-1" aria-label="${esc(t('Открыть лист изделия {mark}', { mark: g.mark }))}">
    ${g.image ? `<img src="${esc(g.image)}" alt="" loading="lazy" decoding="async">` : `<span class="gc__noimg">${esc(g.mark)}</span>`}
  </button>
  <div class="pc__body">
    <p class="pc__kv">${esc(g.group.split(' · ').map(part => td(part)).join(' · '))}${match ? ` · <span class="gc__match gc__match--${'match' in g ? g.match : ''}">${match}</span>` : ''}</p>
    <h3 class="pc__mark">${esc(g.mark)}</h3>
    <p class="gc__name">${esc(tName(g.name, g.mark))}</p>
    ${facts ? `<p class="pc__meta">${facts}</p>` : ''}
    ${g.illustration ? `<p class="gc__ill">${t('Изображение показывает тип изделия')}</p>` : ''}
    ${'note' in g && g.note ? `<p class="gc__note">${esc(g.note)}</p>` : ''}
  </div>
  ${specs && specs.length ? `<table class="pc__specs"><tbody>${specs.map(s => `<tr><th scope="row">${esc(td(s.label))}</th><td>${esc(td(s.value))}</td></tr>`).join('')}</tbody></table>` : ''}
  <div class="pc__acts pc__foot">
    <button type="button" class="chip chip--solid" data-gc-open aria-label="${esc(t('Лист изделия {mark}', { mark: g.mark }))}">${t('Открыть')} ${ICON.arrow}</button>
    <button type="button" class="chip" data-gc-inquiry aria-label="${esc(t('В заявку {mark}', { mark: g.mark }))}">${t('В заявку')}</button>
  </div>
</article>`;
}

export function goodList(items: (GoodCard & { match: MatchKind })[], total: number, ambiguous: boolean): string {
  if (!items.length) {
    return `<div class="empty"><p class="empty__t">${t('В каталоге не найдено')}</p><p>${t('Уточните марку — можно продиктовать по буквам — или назовите изделие словами.')}</p></div>`;
  }
  const head = ambiguous ? `<p class="plist-more">${t('Найдено несколько вариантов — выберите нужный.')}</p>` : '';
  const more = total > items.length ? `<p class="plist-more">${t('Показано {n} из {total}. Уточните марку.', { n: items.length, total })}</p>` : '';
  return `${head}<div class="pcs">${items.map(g => goodCard(g)).join('')}</div>${more}`;
}

export function comparison(items: ProductCard[], rows: CompareRow[]): string {
  const maxH = Math.max(...items.map(i => i.H));
  const figures = items
    .map(i => `<figure><img src="${esc(i.image)}" alt="" style="height:${Math.round((i.H / maxH) * 92)}px"><figcaption><b>${esc(i.mark)}</b><span>${fmt(i.H)} ${t('м')}</span></figcaption></figure>`)
    .join('');
  const body = rows
    .map(r => `<tr class="${r.differs ? 'is-diff' : ''}"><th scope="row">${esc(td(r.label))}${r.differs ? `<span class="sr"> — ${t('отличается')}</span>` : ''}</th>${r.values.map(v => (v == null ? `<td class="is-none">${t('нет данных')}</td>` : `<td>${esc(td(v))}</td>`)).join('')}</tr>`)
    .join('');
  const notes = items.filter(i => i.note).map(i => `<p class="pc__note"><b>${esc(i.mark)}.</b> ${esc(i.note)}</p>`).join('');
  return `
<div class="cmpc" data-slugs="${esc(items.map(i => i.slug).join(','))}" data-marks="${esc(items.map(i => i.mark).join('|'))}">
  <div class="cmpc__stage" aria-hidden="true">${figures}</div>
  <div class="cmpc__scroll" tabindex="0" role="region" aria-label="${esc(t('Таблица сравнения: {marks}', { marks: items.map(i => i.mark).join(', ') }))}">
    <table>
      <thead><tr><th><span class="sr">${t('Параметр')}</span></th>${items.map(i => `<th scope="col">${esc(i.mark)}</th>`).join('')}</tr></thead>
      <tbody>${body}</tbody>
    </table>
  </div>
  <p class="cmpc__legend"><i></i>${t('отличия выделены')}</p>
  ${notes}
  <div class="pc__acts"><button type="button" class="chip chip--solid" data-cmp-page>${t('Открыть сравнение на странице')} ${ICON.arrow}</button></div>
</div>`;
}

export function inquiryCard(draft: InquiryDraft): string {
  const items = draft.items.length
    ? `<ul class="inq__items">${draft.items.map(i => `<li><b>${esc(i.mark)}</b>${i.name ? `<small>${esc(tName(i.name, i.mark))}</small>` : ''}<span>${i.quantity == null ? t('количество не указано') : `${i.quantity.toLocaleString('ru-RU')} ${esc(t(i.unit ?? 'шт'))}.`}</span></li>`).join('')}</ul>`
    : '';
  return `
<div class="inq" data-inq>
  <p class="inq__t">${t('Черновик заявки на расчёт')}</p>
  ${items}
  ${draft.note ? `<p class="inq__note">${esc(draft.note)}</p>` : ''}
  <p class="inq__hint" data-inq-hint>${t('Ничего не отправлено. Черновик попадёт в форму на сайте только после вашего подтверждения; имя и телефон вы укажете в форме сами.')}</p>
  <div class="pc__acts">
    <button type="button" class="chip chip--signal" data-inq-apply>${t('Перенести в форму')}</button>
    <button type="button" class="chip" data-inq-cancel>${t('Отменить')}</button>
  </div>
</div>`;
}

const UNITS = [tk('шт'), tk('компл'), tk('т'), tk('кг'), tk('м')];

/** The buyer's list checked against the catalogue: one editable row per position. */
export function specTable(lines: SpecLine[], fileName: string): string {
  const found = lines.filter(l => l.status === 'found').length;
  const choose = lines.filter(l => l.status === 'choose').length;
  const missing = lines.filter(l => l.status === 'missing').length;
  const summary = [t('найдено {found} из {n}', { found, n: lines.length }), choose ? `${t('уточнить марку')}: ${choose}` : '', missing ? `${t('нет в каталоге')}: ${missing}` : ''].filter(Boolean).join(' · ');
  const rows = lines
    .map((l, i) => {
      const status = t(l.status === 'found' ? 'Найдено' : l.status === 'choose' ? 'Уточните марку' : 'Нет в каталоге');
      const what =
        l.status === 'found'
          ? `<b>${esc(l.mark!)}</b><small>${esc(l.name ?? '')}</small>`
          : l.status === 'choose'
            ? `<select data-spec-pick aria-label="${esc(t('Какая марка имелась в виду: {source}', { source: l.source }))}"><option value="">${t('Выберите марку…')}</option>${l.candidates.map(c => `<option value="${esc(c.slug)}" data-mark="${esc(c.mark)}" data-name="${esc(c.name)}">${esc(c.mark)} — ${esc(tName(c.name, c.mark))}</option>`).join('')}<option value="-">${t('Нет нужной — оставить как в файле')}</option></select>`
            : `<small>${t('войдёт в письмо отдельным списком — завод подберёт или уточнит')}</small>`;
      return `<tr data-i="${i}" class="is-${l.status}">
  <td class="spec__st"><i aria-hidden="true"></i><span class="sr">${status}</span></td>
  <td class="spec__src">${esc(l.source)}</td>
  <td class="spec__what">${what}</td>
  <td class="spec__q"><input type="number" min="0" step="any" inputmode="decimal" data-spec-q value="${l.quantity ?? ''}" aria-label="${esc(t('Количество: {source}', { source: l.source }))}" placeholder="—"></td>
  <td class="spec__u"><select data-spec-u aria-label="${esc(t('Единица: {source}', { source: l.source }))}">${UNITS.map(u => `<option value="${u}"${(l.unit ?? 'шт') === u ? ' selected' : ''}>${t(u)}</option>`).join('')}</select></td>
</tr>`;
    })
    .join('');
  return `
<div class="spec" data-spec>
  <p class="spec__t" data-spec-file="${esc(fileName)}">${esc(t('Список из файла «{name}»', { name: fileName }))}</p>
  <p class="spec__sum" data-spec-sum>${summary}</p>
  <div class="spec__scroll" tabindex="0" role="region" aria-label="${t('Позиции из файла')}">
    <table>
      <thead><tr><th><span class="sr">${t('Статус')}</span></th><th>${t('В файле')}</th><th>${t('В каталоге')}</th><th>${t('Кол-во')}</th><th>${t('Ед.')}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <p class="inq__hint">${t('Проверьте марки и количество — их можно исправить прямо в таблице. Ничего не отправлено.')}</p>
  <div class="pc__acts">
    <button type="button" class="chip chip--signal" data-spec-letter>${t('Составить письмо')}</button>
    <button type="button" class="chip" data-spec-form>${t('Перенести в форму')}</button>
  </div>
</div>`;
}

/** The letter to the company: editable, with what the buyer still has to fill in marked. */
const LETTER_SEND = `
  <form class="letter__send" data-letter-send novalidate>
    <p class="spec__t">${t('Отправить в отдел продаж')}</p>
    <label class="letter__f"><span>${t('Имя')}</span><input name="name" autocomplete="name" required maxlength="120" /></label>
    <label class="letter__f"><span>${t('Телефон')}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required maxlength="40" /></label>
    <label class="letter__f letter__f--wide"><span>${t('Компания')} <i>${t('необязательно')}</i></span><input name="company" autocomplete="organization" maxlength="160" /></label>
    <label class="form__hp" aria-hidden="true">${t('Сайт')}<input name="website" tabindex="-1" autocomplete="off" /></label>
    <button type="submit" class="chip chip--signal">${t('Отправить')}</button>
    <p class="letter__status" role="status" aria-live="polite" data-letter-status></p>
  </form>`;

export function letterCard(body: string, canSend = false): string {
  return `
<div class="letter" data-letter>
  <p class="spec__t">${t('Письмо в компанию')}</p>
  <label class="sr" for="letter-text">${t('Текст письма')}</label>
  <textarea id="letter-text" data-letter-text rows="14" spellcheck="true">${esc(body)}</textarea>
  <p class="inq__hint">${canSend ? t('Поправьте письмо, если нужно, оставьте имя и телефон — и отправьте его в отдел продаж.') : t('Заполните поля в квадратных скобках — ваши данные знаете только вы. Письмо никуда не отправлено.')}${lang === 'ru' ? '' : ` ${t('Письмо написано по-русски — на языке отдела продаж завода.')}`}</p>
  <div class="pc__acts">
    <button type="button" class="chip chip--signal" data-letter-copy>${t('Копировать')}</button>
    <button type="button" class="chip" data-letter-docx>${t('Скачать .docx')}</button>
    <button type="button" class="chip" data-letter-form>${t('Перенести в форму')}</button>
  </div>${canSend ? LETTER_SEND : ''}
</div>`;
}
