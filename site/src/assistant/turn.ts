/**
 * When the visitor has finished speaking. A pause alone is a poor sign: people stop to think in
 * the middle of a mark ("тэ эм… пятьдесят шесть"), after "и", after a number before its unit.
 * The silence needed to end a turn therefore depends on how the words so far end.
 */

/** words after which a phrase is almost never over: conjunctions, prepositions, separators, fillers */
const OPEN_TAIL = new Set([
  // Russian
  'и', 'или', 'а', 'но', 'в', 'во', 'на', 'с', 'со', 'по', 'для', 'от', 'до', 'из', 'к', 'ко', 'у', 'о', 'об', 'про', 'за', 'под', 'над', 'при', 'также', 'ещё', 'еще', 'плюс', 'минус', 'тире', 'дефис', 'дробь', 'слэш', 'слеш', 'точка', 'запятая', 'номер', 'марка', 'марки', 'марку', 'количество', 'это', 'то', 'есть', 'типа', 'как', 'чтобы', 'что', 'который', 'которая', 'мне', 'нужно', 'нужна', 'нужен', 'нужны', 'надо', 'хочу', 'около', 'примерно',
  'э', 'ээ', 'эээ', 'эм', 'ммм', 'мм', 'м', 'ну', 'так', 'вот', 'значит', 'сейчас', 'щас', 'секунду', 'короче',
  // Kazakh
  'және', 'жане', 'мен', 'да', 'де', 'та', 'те', 'үшін', 'ушин', 'немесе', 'тағы', 'тагы', 'нөмір', 'номир', 'маркасы',
  // English
  'and', 'or', 'the', 'a', 'an', 'of', 'for', 'to', 'with', 'um', 'uh', 'er', 'plus', 'dash', 'slash', 'number', 'mark', 'like',
]);

/** letter names said one by one while spelling a mark */
const LETTER_NAME = /^(?:бэ|бе|вэ|ве|гэ|ге|дэ|де|жэ|же|зэ|зе|ка|эл|эль|эм|эн|пэ|пе|эр|эс|тэ|те|эф|ха|цэ|це|че|ша)$/;

const NUMBER_WORD =
  /^(?:\d+[.,]?\d*|ноль|один|одна|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|\p{L}*надцать|двадцать|тридцать|сорок|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто|сто|двести|триста|четыреста|\p{L}*сот|тысяч\p{L}*|бір|бир|екі|еки|үш|уш|төрт|торт|бес|алты|жеті|жети|сегіз|сегиз|тоғыз|тогыз|он|жиырма|отыз|қырық|кырык|елу|алпыс|жетпіс|сексен|тоқсан|жүз|жуз|мың|мын|one|two|three|four|five|six|seven|eight|nine|ten|\p{L}*teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)$/u;

export const TURN = {
  /** an ordinary pause at the end of a finished phrase */
  done: 1200,
  /** after a number: a unit or the rest of the mark may follow */
  number: 2000,
  /** after a conjunction, preposition, letter name or filler */
  open: 2600,
  /** a single word so far: people pause after the first word */
  short: 1900,
} as const;

/** Silence (ms) after which a turn ending with `text` is taken as finished. */
export function holdMs(text: string): number {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\d\s.,-]/gu, ' ')
    .split(/\s+/)
    .map(w => w.replace(/^[.,-]+|[.,]+$/g, ''))
    .filter(Boolean);
  if (!words.length) return TURN.open;
  const last = words[words.length - 1];
  const bare = last.replace(/-/g, '');
  if (last.endsWith('-') || OPEN_TAIL.has(last) || /^(?:э+|м+|а+|е+)$/.test(bare) || LETTER_NAME.test(last)) return TURN.open;
  if (NUMBER_WORD.test(last) || /\d$/.test(last)) return TURN.number;
  if (words.length === 1) return TURN.short;
  return TURN.done;
}
