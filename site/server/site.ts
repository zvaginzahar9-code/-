import raw from '../src/data/site.json' with { type: 'json' };
import type { SitePart } from './site-text.ts';
import { stem } from './products.ts';
import { toRussianTerms } from '../src/i18n/terms.ts';

/**
 * Search over the text of the site's page (src/data/site.json, built from index.html by
 * scripts/site_index.mjs). It answers "what does the page say about…" and gives the place
 * on the page to show the visitor.
 */

export const siteParts = raw as SitePart[];
export const sitePartById = new Map(siteParts.map(p => [p.id, p]));

/**
 * What visitors call a section that its own text does not say: the footer never says "адрес",
 * the request form never says "КП". These are search hints, not facts — answers come from the text.
 */
const HINTS: Record<string, string> = {
  contacts: 'контакты адрес где находится находитесь расположение город офис телефон позвонить связаться директор реквизиты бин',
  request: 'заявка заказать заказ расчёт рассчитать стоимость цена прайс коммерческое предложение кп купить',
  production: 'производство завод цех оборудование станки мощности чпу резка',
  'zinc-t': 'цинкование оцинковка антикоррозийная защита коррозия ржавчина покрытие гост',
  experience: 'опыт проекты объекты построенные реализованные трассы',
  'adv-t': 'преимущества почему сроки качество сертификаты цена гарантия',
  'synergy-t': 'партнёры учредители основатели история кто вы',
  'products-t': 'продукция что производите ассортимент услуги доставка',
  top: 'этапы процесс работы',
};

const fold = (s: string) => s.toLowerCase().replace(/ё/g, 'е');
const stemsOf = (s: string) => (fold(s).match(/[a-zа-яәғқңөұүһі0-9]{3,}/g) ?? []).map(stem);
const isNumber = (w: string) => /^\d+$/.test(w);

interface Indexed {
  part: SitePart;
  text: string[];
  heading: string[];
  hint: string[];
}
const indexed: Indexed[] = siteParts.map(part => ({
  part,
  text: stemsOf(part.text),
  heading: stemsOf(`${part.heading} ${part.section}`),
  hint: stemsOf(HINTS[part.anchor] ?? ''),
}));

/**
 * How well a word of the query meets the words of the page: 1 — the same stem; 0.7 — one stem is
 * the start of the other (5+ letters: "производство" and "производственная"); 0 — not at all.
 */
const meets = (q: string, words: string[]) => {
  let best = 0;
  for (const w of words) {
    if (w === q) return 1;
    if (!isNumber(q) && q.length >= 5 && w.length >= 5 && (w.startsWith(q) || q.startsWith(w))) best = 0.7;
  }
  return best;
};
/**
 * Weights of where a word was met. A hint names what a section is about, so it outweighs a word
 * that only begins like the query's ("контакты" is the footer, not "опоры контактной сети").
 */
const W = { text: 1, hint: 0.9, heading: 0.6 };

export interface SiteHit {
  part: SitePart;
  /** 0–1: the share of the query's words found, the block's own text weighing most */
  score: number;
  /** a word of the query is in the block's own text; if not, it matched by its section only */
  inText: boolean;
}

export function searchSite(query: string, limit = 4): SiteHit[] {
  const words = [...new Set(stemsOf(toRussianTerms(query)))];
  if (!words.length) return [];
  const hits: SiteHit[] = [];
  indexed.forEach(x => {
    let sum = 0;
    let inText = false;
    for (const q of words) {
      const text = meets(q, x.text) * W.text;
      const other = Math.max(meets(q, x.hint) * W.hint, meets(q, x.heading) * W.heading);
      if (text > 0 && text >= other) inText = true;
      sum += Math.max(text, other);
    }
    if (sum > 0) hits.push({ part: x.part, score: sum / words.length, inText });
  });
  // the best first; between equals, the page's own order
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
