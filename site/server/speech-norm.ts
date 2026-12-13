/**
 * Turns dictated or loosely typed text into the form catalogue marks are written in, so that
 * "пэ эс сто десять дробь пять вэ", "ps 110/5v" and "ПС110-5В" all reach the same record.
 *
 *  - Latin letters that look or sound like Cyrillic ones become Cyrillic (marks are Cyrillic);
 *  - number words (Russian, Kazakh, English) become digits: "сто десять" → 110,
 *    "тридцать шесть пятнадцать два" → "36 15 2";
 *  - spoken letter names next to numbers become letters: "пэ сто десять" → "п 110";
 *  - "дробь", "слэш" → "/", "тире", "дефис" → "-", "плюс" → "+".
 *
 * Deterministic and language-agnostic in the sense that it only rewrites tokens it recognises.
 */

const LAT: Record<string, string> = { p: 'п', u: 'у', y: 'у', c: 'с', s: 'с', t: 'т', k: 'к', v: 'в', b: 'б', n: 'н', g: 'г', a: 'а', o: 'о', e: 'е', d: 'д', i: 'и', h: 'х', x: 'х', m: 'м', r: 'р', l: 'л', z: 'з', f: 'ф', w: 'в', j: 'ж', q: 'к' };

/** Cyrillic of other alphabets (Kazakh, Ukrainian…) folded into the Russian letters marks use. */
const FOLD: Record<string, string> = { ё: 'е', ә: 'а', ғ: 'г', қ: 'к', ң: 'н', ө: 'о', ұ: 'у', ү: 'у', һ: 'х', і: 'и', ї: 'и', є: 'е', ў: 'у' };

const UNITS: Record<string, number> = {
  // Russian
  ноль: 0, нуль: 0, один: 1, одна: 1, одно: 1, одного: 1, одной: 1, два: 2, две: 2, двух: 2, три: 3, трех: 3, четыре: 4, четырех: 4, пять: 5, пяти: 5, шесть: 6, шести: 6, семь: 7, семи: 7, восемь: 8, восьми: 8, девять: 9, девяти: 9,
  десять: 10, десяти: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
  // Kazakh
  нол: 0, бир: 1, еки: 2, уш: 3, торт: 4, бес: 5, алты: 6, жети: 7, сегиз: 8, тогыз: 9,
  // English
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90,
  жиырма: 20, отыз: 30, кырык: 40, елу: 50, алпыс: 60, жетпис: 70, сексен: 80, токсан: 90,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const HUNDREDS: Record<string, number> = { сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900 };
/** words that multiply what precedes them: "три тысячи", "бес жүз", "five hundred" */
const MULT: Record<string, number> = { тысяча: 1000, тысячи: 1000, тысяч: 1000, мын: 1000, thousand: 1000, жуз: 100, hundred: 100 };

/** Spoken names of letters; a name becomes a letter only next to a number or another letter name. */
const LETTER_NAMES: Record<string, string> = {
  бэ: 'б', бе: 'б', вэ: 'в', ве: 'в', гэ: 'г', ге: 'г', дэ: 'д', де: 'д', жэ: 'ж', же: 'ж', зэ: 'з', зе: 'з', ка: 'к', эл: 'л', эль: 'л', эм: 'м', эн: 'н', пэ: 'п', пе: 'п', эр: 'р', эс: 'с', тэ: 'т', те: 'т', эф: 'ф', ха: 'х', цэ: 'ц', це: 'ц', че: 'ч', ша: 'ш', у: 'у', о: 'о', а: 'а', е: 'е', э: 'э',
};
/**
 * Letter names written as one word ("тэм" for «тэ эм», "пээс" for «пэ эс») read as the letters they name.
 * Each piece is a two-or-more-letter name or a single consonant; null if the word cannot be read so
 * or reads as itself.
 */
export function gluedLetterNames(word: string): string | null {
  const w = word.toLowerCase();
  if (w.length < 3 || w.length > 10 || !/^[а-я]+$/.test(w)) return null;
  const best: (string | null)[] = [''];
  for (let i = 1; i <= w.length; i++) {
    best[i] = null;
    for (let k = Math.max(0, i - 3); k < i; k++) {
      if (best[k] === null) continue;
      const piece = w.slice(k, i);
      const letter = piece.length >= 2 ? LETTER_NAMES[piece] : /[бвгджзйклмнпрстфхцчшщ]/.test(piece) ? piece : undefined;
      if (letter === undefined) continue;
      const cand = best[k] + letter;
      if (best[i] === null || cand.length < best[i]!.length) best[i] = cand;
    }
  }
  const out = best[w.length];
  return out && out !== w ? out : null;
}
const SEPARATORS: Record<string, string> = { дробь: '/', слэш: '/', слеш: '/', slash: '/', тире: '-', дефис: '-', dash: '-', плюс: '+', plus: '+' };

export const foldLetters = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ёәғқңөұүһіїєў]/g, ch => FOLD[ch] ?? ch)
    .replace(/[a-z]/g, ch => LAT[ch] ?? ch)
    .replace(/[‐‑–—−]/g, '-');

const isNum = (t: string) => /^\d+$/.test(t);

const KZ_UNITS = new Set(['бир', 'еки', 'уш', 'торт', 'бес', 'алты', 'жети', 'сегиз', 'тогыз']);

/** Value and place of a number word; null for other words. `next` resolves words that are also ordinary words. */
function numberWord(tok: string, next: string | undefined): { v: number; place: number; mult?: boolean; teen?: boolean } | null {
  if (HUNDREDS[tok] !== undefined) return { v: HUNDREDS[tok], place: 100 };
  if (TENS[tok] !== undefined) return { v: TENS[tok], place: 10 };
  // Kazakh "он" (10) is also the Russian "он": only a number when a Kazakh unit follows ("он бес" = 15)
  if (tok === 'он') return next && KZ_UNITS.has(next) ? { v: 10, place: 10 } : null;
  // "десять" … "девятнадцать" fill the tens and the units at once
  if (UNITS[tok] !== undefined) return UNITS[tok] >= 10 ? { v: UNITS[tok], place: 10, teen: true } : { v: UNITS[tok], place: 1 };
  if (MULT[tok] !== undefined) return { v: MULT[tok], place: MULT[tok], mult: true };
  return null;
}

/**
 * Joins number words into numbers. A word extends the current number only if it fills a lower
 * place ("сто" + "десять" = 110); otherwise a new number starts ("тридцать шесть пятнадцать" → 36 15).
 */
function numbersToDigits(tokens: string[]): string[] {
  const out: string[] = [];
  let value: number | null = null;
  let low = Infinity; // the smallest place filled so far in the current number
  const flush = () => {
    if (value !== null) out.push(String(value));
    value = null;
    low = Infinity;
  };
  for (let i = 0; i < tokens.length; i++) {
    const w = numberWord(tokens[i], tokens[i + 1]);
    if (!w) {
      flush();
      out.push(tokens[i]);
      continue;
    }
    if (w.mult) {
      // "три тысячи", "бес жүз", "five hundred"; a bare "тысяча" is 1000
      if (value !== null && value < w.v) {
        value *= w.v;
        low = w.v;
      } else {
        flush();
        value = w.v;
        low = w.v;
      }
      continue;
    }
    // a word extends the number only into a place that is still free; a teen needs tens and units
    if (value !== null && low > w.place) {
      value += w.v;
    } else {
      flush();
      value = w.v;
    }
    low = w.teen ? 1 : w.place;
  }
  flush();
  return out;
}

/** Splits into word, number and separator tokens; letter↔digit boundaries split too ("пс110" → "пс", "110"). */
export function tokens(text: string, keepLatin = false): string[] {
  const folded = keepLatin
    ? text.toLowerCase().replace(/[ёәғқңөұүһіїєў]/g, ch => FOLD[ch] ?? ch).replace(/[‐‑–—−]/g, '-')
    : foldLetters(text);
  return folded.replace(/(\d)[.,](\d)/g, '$1.$2').match(/\d+(?:\.\d+)?|[а-яa-z]+|[/+\-]/g) ?? [];
}

const toCyrillic = (t: string) => t.replace(/[a-z]/g, ch => LAT[ch] ?? ch);

/**
 * The text with number words as digits and spoken letter names merged into marks.
 * Ordinary words are kept, so the result still reads as the original sentence.
 */
export function normalizeSpoken(text: string): string {
  // English number words are read before Latin letters are folded into Cyrillic ones
  const raw = tokens(text, true);
  const sep = raw.map(t => SEPARATORS[t] ?? t);
  const nums = numbersToDigits(sep).map(toCyrillic);
  // letter names: a run of them directly followed by a number is the letter part of a mark
  const out: string[] = [];
  for (let i = 0; i < nums.length; i++) {
    if (LETTER_NAMES[nums[i]] !== undefined) {
      let j = i;
      while (j < nums.length && LETTER_NAMES[nums[j]] !== undefined) j++;
      const run = nums.slice(i, j);
      const prev = out[out.length - 1];
      // a lone vowel is usually a word ("а 110 есть?"): only at the start or after a separator;
      // "у" is a common mark prefix (У220-1) and is taken unless it follows a number
      const lone = run.length === 1 && ['а', 'о', 'е', 'э'].includes(run[0]);
      const ok = j < nums.length && isNum(nums[j]) && (!lone || prev === undefined || /^[/+\-]$/.test(prev)) && !(run[0] === 'у' && run.length === 1 && prev !== undefined && isNum(prev));
      // a letter suffix right after a number: "пять вэ" → "5 в" (ПС110-5В); one- and two-letter
      // words that are common after numbers ("же", "те", "не") are left alone
      const suffix = prev !== undefined && isNum(prev) && run.every(r => r.length >= 2 && !['же', 'те', 'де', 'не', 'ве'].includes(r));
      if (ok || suffix) {
        out.push(run.map(r => LETTER_NAMES[r]).join(''));
        i = j - 1;
        continue;
      }
    }
    out.push(nums[i]);
  }
  return out.join(' ').replace(/\s*([/+])\s*/g, '$1').replace(/(\S)\s*-\s*(\S)/g, '$1-$2');
}

/** Runs of letters and of digits: the comparable skeleton of a mark ("ПС110-5В" → ["пс","110","5","в"]). */
export function markRuns(s: string): string[] {
  return foldLetters(s).match(/\d+|[а-яa-z]+/g) ?? [];
}
