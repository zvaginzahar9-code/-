import type { SpecLine } from './protocol';

/**
 * The letter to the company, built from the buyer's list as it was checked against the catalogue.
 * The text is a fixed template: positions, quantities and units come from the table the buyer has
 * seen and corrected, never from a language model. What only the buyer knows (their company,
 * contact person, phone, object) is left as clearly marked blanks for them to fill in.
 */

export const COMPANY = 'ТОО «Энергоконструкция»';
export const BLANK = (what: string) => `[${what}]`;

const qty = (q: number | null, unit: string | null) => (q == null ? 'количество уточню' : `${q.toLocaleString('ru-RU')} ${unit ?? 'шт'}.`);

export function buildLetter(lines: SpecLine[], today = new Date()): { subject: string; body: string } {
  // the same product named twice in the list (two rows, two spellings) becomes one position
  const found: SpecLine[] = [];
  for (const l of lines.filter(l => l.status === 'found' && l.mark)) {
    const same = found.find(f => f.slug === l.slug && (f.unit ?? 'шт') === (l.unit ?? 'шт') && f.quantity != null && l.quantity != null);
    if (same) same.quantity = same.quantity! + l.quantity!;
    else found.push({ ...l });
  }
  const other = lines.filter(l => !(l.status === 'found' && l.mark));
  const date = today.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const parts: string[] = [];
  parts.push(`Кому: ${COMPANY}, отдел продаж`);
  parts.push(`От: ${BLANK('Название вашей компании')}`);
  parts.push(`Дата: ${date}`);
  parts.push('');
  parts.push('Тема: запрос коммерческого предложения на поставку металлоконструкций');
  parts.push('');
  parts.push('Здравствуйте!');
  parts.push('');
  parts.push(found.length ? 'Просим рассчитать стоимость и сроки изготовления и поставки следующих изделий по каталогу вашего сайта:' : 'Просим рассчитать стоимость и сроки изготовления и поставки следующих изделий:');
  parts.push('');
  found.forEach((l, i) => parts.push(`${i + 1}. ${l.name ?? l.mark} (марка ${l.mark}) — ${qty(l.quantity, l.unit)}`));
  if (other.length) {
    parts.push('');
    parts.push(found.length ? 'Также просим подобрать или уточнить по позициям, которых нет в каталоге сайта или марка которых требует уточнения:' : 'Позиции из нашего списка (марку прошу уточнить или подобрать аналог):');
    other.forEach((l, i) => parts.push(`${found.length + i + 1}. ${l.source} — ${qty(l.quantity, l.unit)}`));
  }
  parts.push('');
  parts.push(`Объект и адрес поставки: ${BLANK('объект, город')}`);
  parts.push(`Желаемый срок поставки: ${BLANK('срок')}`);
  parts.push(`Условия оплаты и доставки: ${BLANK('при необходимости')}`);
  parts.push('');
  parts.push('С уважением,');
  parts.push(BLANK('ФИО, должность'));
  parts.push(BLANK('Компания, БИН'));
  parts.push(`Тел.: ${BLANK('телефон')}`);
  parts.push(`E-mail: ${BLANK('e-mail')}`);
  return { subject: 'Запрос коммерческого предложения на поставку металлоконструкций', body: parts.join('\n') };
}

/**
 * The letter as the sales department receives it when the buyer sends it from the chat: blanks
 * the buyer left empty are dropped (the contact details travel in their own fields), so the
 * department never reads «[срок]».
 */
export function filledLetter(text: string): string {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const stripped = line.replace(/\[[^\]\n]{1,40}\]/g, '').trimEnd();
    // a line that was only a blank, or a label whose value is a blank
    if (stripped !== line.trimEnd() && (!stripped.trim() || /:\s*$/.test(stripped))) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** the short list for the site's request form: positions only, the form already has contact fields */
export function formText(lines: SpecLine[]): string {
  return lines
    .map(l => (l.status === 'found' && l.mark ? `${l.name ?? l.mark} (${l.mark}) — ${qty(l.quantity, l.unit)}` : `${l.source} — ${qty(l.quantity, l.unit)} (нет в каталоге сайта / уточнить марку)`))
    .join('\n');
}
