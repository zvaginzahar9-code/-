/**
 * The language a message is written in, told apart by its letters and common words. Shared by the
 * server (the wording of its own replies) and the page (which voice reads an answer, which language
 * the browser listens for). Only the languages the site answers in are told apart; any other text
 * in Latin letters counts as English, and in Cyrillic as Russian.
 */
export type Lang = 'ru' | 'kk' | 'en';

/** letters that occur in Kazakh but not in Russian */
const KAZAKH_LETTERS = /[әғқңөұүһі]/i;
/** frequent Kazakh words written without the special letters (phones often lack them) */
const KAZAKH_WORDS = /(?<![\p{L}])(керек|бар|жок|жоқ|сатып|алу|алгым|алғым|канша|қанша|кандай|қандай|бага|баға|рахмет|салем|сәлем|сиз|сіз|маган|маған|мен|бизге|бізге|туралы|кайда|қайда|дана|жане|және|деген|ушин|үшін)(?![\p{L}])/giu;

export function detectLang(text: string): Lang | null {
  const t = text.normalize('NFC');
  const cyr = (t.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const lat = (t.match(/[A-Za-z]/g) ?? []).length;
  if (!cyr && !lat) return null;
  // marks alone ("П110-2", "ТМ-56, МС-26,2") are no language: the caller falls back to the page's
  if (!/\p{Ll}{2,}/u.test(t)) return null;
  if (cyr >= lat) {
    if (KAZAKH_LETTERS.test(t)) return 'kk';
    return (t.match(KAZAKH_WORDS) ?? []).length >= 2 ? 'kk' : 'ru';
  }
  // marks like "P110-2" or "TM-56" inside Russian text do not make it English
  const words = (t.match(/[A-Za-z]{3,}/g) ?? []).length;
  return words ? 'en' : cyr ? 'ru' : null;
}

/** BCP 47 tags for speech recognition and synthesis */
export const SPEECH_TAG: Record<Lang, string> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' };

/** The visitor's preferred language among the supported ones, from the browser settings. */
export function browserLang(): Lang {
  const list = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language ?? ''];
  for (const l of list) {
    const code = l.toLowerCase().slice(0, 2);
    if (code === 'kk') return 'kk';
    if (code === 'ru' || code === 'uk' || code === 'be') return 'ru';
    if (code === 'en') return 'en';
  }
  return 'ru';
}
