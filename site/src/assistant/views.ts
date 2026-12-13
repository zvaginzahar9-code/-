import { fmt } from '../core/env';
import type { CompareRow, GoodCard, GoodDetails, InquiryDraft, MatchKind, ProductCard, ProductDetails, SpecLine } from './protocol';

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

const mass = (m: number | null) => (m == null ? null : `${m.toLocaleString('ru-RU')} кг`);
const metres = (v: number | null, digits = 1) => (v == null ? null : `${fmt(v, digits)} м`);
const cell = (v: string | null) => (v == null ? '<dd class="is-none">нет данных</dd>' : `<dd>${esc(v)}</dd>`);

export function productCard(p: ProductCard | ProductDetails, selected: boolean): string {
  const specs = 'specs' in p ? p.specs.filter(s => s.label !== 'Наименование изделия') : null;
  return `
<article class="pc" data-slug="${esc(p.slug)}" data-mark="${esc(p.mark)}">
  <button class="pc__draw" type="button" data-pc-open tabindex="-1" aria-label="Открыть чертёжный лист опоры ${esc(p.mark)}">
    <img src="${esc(p.image)}" alt="" loading="lazy" decoding="async">
  </button>
  <div class="pc__body">
    <p class="pc__kv">Стальная опора ВЛ ${p.kv} кВ</p>
    <h3 class="pc__mark">${esc(p.mark)}</h3>
    <dl class="pc__keys">
      <div><dt>Высота H</dt>${cell(metres(p.H))}</div>
      <div><dt>Масса с цинком</dt>${cell(mass(p.mass))}</div>
      <div><dt>База L</dt>${cell(metres(p.L, 2))}</div>
    </dl>
    ${p.note ? `<p class="pc__note">${esc(p.note)}</p>` : ''}
    ${specs ? '' : `<p class="pc__meta">${[p.wire ? `Провод: ${esc(p.wire)}` : '', p.project ? `Типовой проект ${esc(p.project)}` : 'Типовой проект в каталоге не указан'].filter(Boolean).join(' · ')}</p>`}
  </div>
  ${specs ? `<table class="pc__specs"><tbody>${specs.map(s => `<tr><th scope="row">${esc(s.label)}</th><td>${esc(s.value)}</td></tr>`).join('')}</tbody></table>` : ''}
  <div class="pc__acts pc__foot">
    <button type="button" class="chip chip--solid" data-pc-open aria-label="Чертёж ${esc(p.mark)}">Чертёж ${ICON.arrow}</button>
    <button type="button" class="chip" data-pc-compare aria-pressed="${selected}" aria-label="Сравнить ${esc(p.mark)}">Сравнить</button>
    <button type="button" class="chip" data-pc-inquiry aria-label="В заявку ${esc(p.mark)}">В заявку</button>
  </div>
</article>`;
}

export function productList(items: ProductCard[], total: number, selected: (slug: string) => boolean): string {
  if (!items.length) {
    return `<div class="empty"><p class="empty__t">В каталоге ничего не найдено</p><p>По этим условиям опор нет. Попробуйте изменить класс напряжения, высоту или марку.</p></div>`;
  }
  const more = total > items.length ? `<p class="plist-more">Показано ${items.length} из ${total} подходящих. Уточните запрос или откройте каталог на странице.</p>` : '';
  return `<div class="pcs">${items.map(p => productCard(p, selected(p.slug))).join('')}</div>${more}`;
}

const MATCH_LABEL: Record<MatchKind, string> = { exact: '', family: 'из семейства', fuzzy: 'похожая марка', words: 'по названию' };

/** A product of any kind: picture, mark, name, section, the figures the catalogue gives, actions. */
export function goodCard(g: (GoodCard & { match?: MatchKind }) | GoodDetails): string {
  const specs = 'specs' in g ? g.specs : null;
  const facts = [g.mass != null ? `Масса ${g.mass.toLocaleString('ru-RU')} кг` : '', g.H != null ? `Высота ${fmt(g.H)} м` : '', g.doc ? `Чертёж / серия ${esc(g.doc)}` : ''].filter(Boolean).join(' · ');
  const match = 'match' in g && g.match ? MATCH_LABEL[g.match] : '';
  return `
<article class="pc gc" data-slug="${esc(g.slug)}" data-mark="${esc(g.mark)}" data-kind="${g.kind}" data-name="${esc(g.name)}">
  <button class="pc__draw" type="button" data-gc-open tabindex="-1" aria-label="Открыть лист изделия ${esc(g.mark)}">
    ${g.image ? `<img src="${esc(g.image)}" alt="" loading="lazy" decoding="async">` : `<span class="gc__noimg">${esc(g.mark)}</span>`}
  </button>
  <div class="pc__body">
    <p class="pc__kv">${esc(g.group)}${match ? ` · <span class="gc__match gc__match--${'match' in g ? g.match : ''}">${match}</span>` : ''}</p>
    <h3 class="pc__mark">${esc(g.mark)}</h3>
    <p class="gc__name">${esc(g.name)}</p>
    ${facts ? `<p class="pc__meta">${facts}</p>` : ''}
    ${g.illustration ? '<p class="gc__ill">Изображение показывает тип изделия</p>' : ''}
    ${'note' in g && g.note ? `<p class="gc__note">${esc(g.note)}</p>` : ''}
  </div>
  ${specs && specs.length ? `<table class="pc__specs"><tbody>${specs.map(s => `<tr><th scope="row">${esc(s.label)}</th><td>${esc(s.value)}</td></tr>`).join('')}</tbody></table>` : ''}
  <div class="pc__acts pc__foot">
    <button type="button" class="chip chip--solid" data-gc-open aria-label="Лист изделия ${esc(g.mark)}">Открыть ${ICON.arrow}</button>
    <button type="button" class="chip" data-gc-inquiry aria-label="В заявку ${esc(g.mark)}">В заявку</button>
  </div>
</article>`;
}

export function goodList(items: (GoodCard & { match: MatchKind })[], total: number, ambiguous: boolean): string {
  if (!items.length) {
    return `<div class="empty"><p class="empty__t">В каталоге не найдено</p><p>Уточните марку — можно продиктовать по буквам — или назовите изделие словами.</p></div>`;
  }
  const head = ambiguous ? `<p class="plist-more">Найдено несколько вариантов — выберите нужный.</p>` : '';
  const more = total > items.length ? `<p class="plist-more">Показано ${items.length} из ${total}. Уточните марку.</p>` : '';
  return `${head}<div class="pcs">${items.map(g => goodCard(g)).join('')}</div>${more}`;
}

export function comparison(items: ProductCard[], rows: CompareRow[]): string {
  const maxH = Math.max(...items.map(i => i.H));
  const figures = items
    .map(i => `<figure><img src="${esc(i.image)}" alt="" style="height:${Math.round((i.H / maxH) * 92)}px"><figcaption><b>${esc(i.mark)}</b><span>${fmt(i.H)} м</span></figcaption></figure>`)
    .join('');
  const body = rows
    .map(r => `<tr class="${r.differs ? 'is-diff' : ''}"><th scope="row">${esc(r.label)}${r.differs ? '<span class="sr"> — отличается</span>' : ''}</th>${r.values.map(v => (v == null ? '<td class="is-none">нет данных</td>' : `<td>${esc(v)}</td>`)).join('')}</tr>`)
    .join('');
  const notes = items.filter(i => i.note).map(i => `<p class="pc__note"><b>${esc(i.mark)}.</b> ${esc(i.note)}</p>`).join('');
  return `
<div class="cmpc" data-slugs="${esc(items.map(i => i.slug).join(','))}" data-marks="${esc(items.map(i => i.mark).join('|'))}">
  <div class="cmpc__stage" aria-hidden="true">${figures}</div>
  <div class="cmpc__scroll" tabindex="0" role="region" aria-label="Таблица сравнения: ${esc(items.map(i => i.mark).join(', '))}">
    <table>
      <thead><tr><th><span class="sr">Параметр</span></th>${items.map(i => `<th scope="col">${esc(i.mark)}</th>`).join('')}</tr></thead>
      <tbody>${body}</tbody>
    </table>
  </div>
  <p class="cmpc__legend"><i></i>отличия выделены</p>
  ${notes}
  <div class="pc__acts"><button type="button" class="chip chip--solid" data-cmp-page>Открыть сравнение на странице ${ICON.arrow}</button></div>
</div>`;
}

export function inquiryCard(draft: InquiryDraft): string {
  const items = draft.items.length
    ? `<ul class="inq__items">${draft.items.map(i => `<li><b>${esc(i.mark)}</b>${i.name ? `<small>${esc(i.name)}</small>` : ''}<span>${i.quantity == null ? 'количество не указано' : `${i.quantity.toLocaleString('ru-RU')} ${esc(i.unit ?? 'шт')}.`}</span></li>`).join('')}</ul>`
    : '';
  return `
<div class="inq" data-inq>
  <p class="inq__t">Черновик заявки на расчёт</p>
  ${items}
  ${draft.note ? `<p class="inq__note">${esc(draft.note)}</p>` : ''}
  <p class="inq__hint" data-inq-hint>Ничего не отправлено. Черновик попадёт в форму на сайте только после вашего подтверждения; имя и телефон вы укажете в форме сами.</p>
  <div class="pc__acts">
    <button type="button" class="chip chip--signal" data-inq-apply>Перенести в форму</button>
    <button type="button" class="chip" data-inq-cancel>Отменить</button>
  </div>
</div>`;
}

const UNITS = ['шт', 'компл', 'т', 'кг', 'м'];

/** The buyer's list checked against the catalogue: one editable row per position. */
export function specTable(lines: SpecLine[], fileName: string): string {
  const found = lines.filter(l => l.status === 'found').length;
  const choose = lines.filter(l => l.status === 'choose').length;
  const missing = lines.filter(l => l.status === 'missing').length;
  const summary = [`найдено ${found} из ${lines.length}`, choose ? `уточнить марку: ${choose}` : '', missing ? `нет в каталоге: ${missing}` : ''].filter(Boolean).join(' · ');
  const rows = lines
    .map((l, i) => {
      const status = l.status === 'found' ? 'Найдено' : l.status === 'choose' ? 'Уточните марку' : 'Нет в каталоге';
      const what =
        l.status === 'found'
          ? `<b>${esc(l.mark!)}</b><small>${esc(l.name ?? '')}</small>`
          : l.status === 'choose'
            ? `<select data-spec-pick aria-label="Какая марка имелась в виду: ${esc(l.source)}"><option value="">Выберите марку…</option>${l.candidates.map(c => `<option value="${esc(c.slug)}" data-mark="${esc(c.mark)}" data-name="${esc(c.name)}">${esc(c.mark)} — ${esc(c.name)}</option>`).join('')}<option value="-">Нет нужной — оставить как в файле</option></select>`
            : '<small>войдёт в письмо отдельным списком — завод подберёт или уточнит</small>';
      return `<tr data-i="${i}" class="is-${l.status}">
  <td class="spec__st"><i aria-hidden="true"></i><span class="sr">${status}</span></td>
  <td class="spec__src">${esc(l.source)}</td>
  <td class="spec__what">${what}</td>
  <td class="spec__q"><input type="number" min="0" step="any" inputmode="decimal" data-spec-q value="${l.quantity ?? ''}" aria-label="Количество: ${esc(l.source)}" placeholder="—"></td>
  <td class="spec__u"><select data-spec-u aria-label="Единица: ${esc(l.source)}">${UNITS.map(u => `<option${(l.unit ?? 'шт') === u ? ' selected' : ''}>${u}</option>`).join('')}</select></td>
</tr>`;
    })
    .join('');
  return `
<div class="spec" data-spec>
  <p class="spec__t">Список из файла «${esc(fileName)}»</p>
  <p class="spec__sum" data-spec-sum>${summary}</p>
  <div class="spec__scroll" tabindex="0" role="region" aria-label="Позиции из файла">
    <table>
      <thead><tr><th><span class="sr">Статус</span></th><th>В файле</th><th>В каталоге</th><th>Кол-во</th><th>Ед.</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <p class="inq__hint">Проверьте марки и количество — их можно исправить прямо в таблице. Ничего не отправлено.</p>
  <div class="pc__acts">
    <button type="button" class="chip chip--signal" data-spec-letter>Составить письмо</button>
    <button type="button" class="chip" data-spec-form>Перенести в форму</button>
  </div>
</div>`;
}

/** The letter to the company: editable, with what the buyer still has to fill in marked. */
const LETTER_SEND = `
  <form class="letter__send" data-letter-send novalidate>
    <p class="spec__t">Отправить в отдел продаж</p>
    <label class="letter__f"><span>Имя</span><input name="name" autocomplete="name" required maxlength="120" /></label>
    <label class="letter__f"><span>Телефон</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required maxlength="40" /></label>
    <label class="letter__f letter__f--wide"><span>Компания <i>необязательно</i></span><input name="company" autocomplete="organization" maxlength="160" /></label>
    <label class="form__hp" aria-hidden="true">Сайт<input name="website" tabindex="-1" autocomplete="off" /></label>
    <button type="submit" class="chip chip--signal">Отправить</button>
    <p class="letter__status" role="status" aria-live="polite" data-letter-status></p>
  </form>`;

export function letterCard(body: string, canSend = false): string {
  return `
<div class="letter" data-letter>
  <p class="spec__t">Письмо в компанию</p>
  <label class="sr" for="letter-text">Текст письма</label>
  <textarea id="letter-text" data-letter-text rows="14" spellcheck="true">${esc(body)}</textarea>
  <p class="inq__hint">${canSend ? 'Поправьте письмо, если нужно, оставьте имя и телефон — и отправьте его в отдел продаж.' : 'Заполните поля в квадратных скобках — ваши данные знаете только вы. Письмо никуда не отправлено.'}</p>
  <div class="pc__acts">
    <button type="button" class="chip chip--signal" data-letter-copy>Копировать</button>
    <button type="button" class="chip" data-letter-docx>Скачать .docx</button>
    <button type="button" class="chip" data-letter-form>Перенести в форму</button>
  </div>${canSend ? LETTER_SEND : ''}
</div>`;
}
