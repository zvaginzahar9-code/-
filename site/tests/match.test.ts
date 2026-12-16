import { describe, expect, it } from 'vitest';
import { gluedLetterNames, normalizeSpoken } from '../server/speech-norm.ts';
import { findGoods, goods, isAmbiguous, resolveGood } from '../server/products.ts';

const top = (q: string) => findGoods(q)[0];
const has = (mark: string) => goods.some(g => g.mark === mark);

describe('normalizeSpoken: dictation into the form marks are written in', () => {
  it.each([
    ['сто десять', '110'],
    ['тридцать шесть пятнадцать два', '36 15 2'],
    ['двести двадцать', '220'],
    ['сто пятнадцать', '115'],
    ['двадцать пятнадцать', '20 15'],
    ['пэ сто десять дробь два', 'п 110/2'],
    ['пэ эс сто десять тире пять вэ', 'пс 110-5 в'],
    ['двадцать девять запятая три', '29 запятая 3'],
    ['три тысячи двести', '3200'],
    ['тм елу алты', 'тм 56'],
    ['бес жүз', '500'],
    ['он бес', '15'],
    ['tm fifty six', 'тм 56'],
    ['ps110-5v', 'пс 110-5 в'],
  ])('%s → %s', (input, out) => {
    expect(normalizeSpoken(input)).toBe(out);
  });

  it('keeps ordinary words and does not turn pronouns into numbers', () => {
    expect(normalizeSpoken('он нужен срочно')).toBe('он нужен срочно');
    expect(normalizeSpoken('а 110 есть')).toBe('а 110 есть');
  });
});

describe('findGoods: the product the buyer means', () => {
  it.each([
    ['пэ сто десять два', 'П110-2'],
    ['П 110-2', 'П110-2'],
    ['p110-2', 'П110-2'],
    ['ps110-5v', 'ПС110-5В'],
    ['опора пэ эс сто десять пять вэ', 'ПС110-5В'],
    ['траверса тм пятьдесят шесть сорок штук', 'ТМ-56'],
    ['ТМ56', 'ТМ-56'],
    ['тм елу алты', 'ТМ-56'],
    ['tm fifty six', 'ТМ-56'],
    ['крюк КН 12', 'КН-12'],
    ['мачта МТП десять', 'МТП-10'],
    ['мачта фермная ТМ 36 15 2', 'ТМ-36-15-2'],
    ['балка бэ тридцать пять один дробь десять двадцать четыре', 'Б35-1/10-24'],
    ['МТЦ-12', 'МТЦ-12'],
  ])('%s → %s', (q, mark) => {
    expect(has(mark), `${mark} is in the catalogue`).toBe(true);
    const m = top(q);
    expect(m?.good.mark).toBe(mark);
    expect(m?.kind).toBe('exact');
  });

  it('a mark inside a longer mark that is also named loses to the longer one', () => {
    const marks = findGoods('ПС110-5В').map(m => m.good.mark);
    expect(marks[0]).toBe('ПС110-5В');
  });

  it('a family name lists its marks instead of picking one', () => {
    const m = findGoods('опоры П110', { limit: 30 });
    expect(m.length).toBeGreaterThan(1);
    expect(m.every(x => x.good.mark.startsWith('П110'))).toBe(true);
    expect(isAmbiguous(m)).toBe(true);
  });

  it('one slip in a letter is found as a near match, not as exact', () => {
    const m = findGoods('ТН-56');
    expect(m.some(x => x.good.mark === 'ТМ-56' && x.kind === 'fuzzy')).toBe(true);
  });

  it('a swapped pair of digits is offered only as a near match, never as the product itself', () => {
    // a two-digit mark whose swapped twin is not in the catalogue ("ТМ-65" is a real mark, so the pair is picked here)
    const marks = new Set(goods.map(g => g.mark));
    const pick = goods.find(g => /^[А-Я]{2}-\d\d$/.test(g.mark) && g.mark[3] !== g.mark[4] && !marks.has(g.mark.slice(0, 3) + g.mark[4] + g.mark[3]))!;
    const swapped = pick.mark.slice(0, 3) + pick.mark[4] + pick.mark[3];
    const m = findGoods(swapped);
    expect(m.find(x => x.good.mark === pick.mark)?.kind).toBe('fuzzy');
    expect(isAmbiguous(m)).toBe(true);
  });

  it('a different number is never offered as the same product', () => {
    expect(findGoods('ТМ-5600').some(x => x.good.mark === 'ТМ-56')).toBe(false);
    expect(findGoods('КН-120').some(x => x.good.mark === 'КН-12' && x.kind === 'exact')).toBe(false);
  });

  it('a product named by words is found by its name', () => {
    const m = findGoods('мачта телескопическая', { limit: 50 });
    expect(m.length).toBeGreaterThan(5);
    expect(m.every(x => /телескопическ/i.test(x.good.name))).toBe(true);
  });

  it('dictated "двести двадцать два" may mean 220-2', () => {
    const mark = goods.find(g => /^У220-2$/.test(g.mark))?.mark;
    if (!mark) return;
    expect(findGoods('у двести двадцать два').some(x => x.good.mark === mark)).toBe(true);
  });

  it('a mark shared by several groups is reported as ambiguous', () => {
    const counts = new Map<string, number>();
    // among «Изделия» only: a lineup tower repeated there is one product (tested below)
    for (const g of goods) if (g.kind === 'item') counts.set(g.mark, (counts.get(g.mark) ?? 0) + 1);
    const towerMarks = new Set(goods.filter(g => g.kind === 'tower').map(g => g.mark));
    const shared = [...counts].find(([m, n]) => n > 1 && /\d/.test(m) && !towerMarks.has(m))![0];
    const m = findGoods(shared);
    expect(m.filter(x => x.good.mark === shared).length).toBeGreaterThan(1);
    expect(isAmbiguous(m)).toBe(true);
    expect(resolveGood(shared)).toBeNull();
  });

  it('resolveGood takes a slug or a unique mark in any spelling', () => {
    expect(resolveGood('p110-2')?.mark).toBe('П110-2');
    expect(resolveGood('hardware-tm-56')?.mark).toBe('ТМ-56');
  });

  it('a lineup tower also listed among «Изделия» is one product, not a choice', () => {
    const m = findGoods('П110-2');
    expect(m[0].good.slug).toBe('p110-2');
    expect(isAmbiguous(m)).toBe(false);
    expect(resolveGood('п110-2')?.slug).toBe('p110-2');
  });

  it('reads letter names glued into one word, as a model may write them', () => {
    const m = findGoods('ТЭМ-56');
    expect(m[0].good.mark).toBe('ТМ-56');
    expect(isAmbiguous(m)).toBe(false);
    expect(gluedLetterNames('пээс')).toBe('пс');
    expect(gluedLetterNames('опора')).toBeNull();
  });
});

describe('when to ask which one', () => {
  const ask = (q: string) => isAmbiguous(findGoods(q, { limit: 40 }));

  it('takes a named mark as meant, even when a variant with a letter exists', () => {
    // ТМ-1с, Х-1м, ПС110-5В are variants of those marks; whoever names ТМ-1 asked for ТМ-1
    for (const q of ['ТМ-1', 'Х-1', 'ПС110-5', 'пэ эс сто десять пять', 'траверса тэ эм один']) expect(ask(q), q).toBe(false);
  });

  it('still asks when the marks that begin the same go on with a number: a family', () => {
    expect(ask('П110')).toBe(true); // П110-1, П110-2…
  });

  it('still asks when two different products carry the same mark', () => {
    expect(ask('ОГ-1')).toBe(true); // a cap and a plate
    expect(ask('ПС-110')).toBe(true); // a portal and a tower
  });

  it('a lineup tower listed again among «Изделия» is one product, not a choice', () => {
    expect(ask('П110-2')).toBe(false);
  });
});

describe('findGoods: product words in English and Kazakh', () => {
  const groupOf = (q: string) => findGoods(q).map(m => m.good.name);
  it.each([
    ['crossarm TM-56', 'ТМ-56'],
    ['traverse ТМ-1', 'ТМ-1'],
    ['найзағай қағар МС-26,2', 'МС-26,2'],
    ['power line tower П110-2', 'П110-2'],
  ])('%s → %s', (q, mark) => expect(top(q).good.mark).toBe(mark));

  it.each([
    ['lightning rod', /Молниеотвод/],
    ['pile cap', /Ростверк/],
    ['galvanized clamp', /Хомут/],
    ['cell tower', /сотовой связи/],
    ['найзағай қағар', /Молниеотвод/],
    ['траверсалар', /Траверс/],
  ])('%s finds %s', (q, name) => {
    const names = groupOf(q);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(n).toMatch(name);
  });
});
