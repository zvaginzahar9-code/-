import { describe, expect, it } from 'vitest';
import { detectLang } from '../src/assistant/lang.ts';
import { safeAnswer } from '../server/guard.ts';
import { normalizeSpoken } from '../server/speech-norm.ts';
import { findGoods } from '../server/products.ts';

describe('language of a message', () => {
  it.each([
    ['Нужна траверса ТМ-56, сорок штук', 'ru'],
    ['Маған ТМ-56 траверсасы керек, қырық дана', 'kk'],
    ['Маган ТМ-56 керек, канша турады', 'kk'],
    ['I need forty TM-56 cross-arms', 'en'],
    ['П110-2', null],
    ['ТМ-56, МС-26,2', null],
    ['П110-2 40 шт', 'ru'],
    ['P110-2', null],
    ['123', null],
  ] as const)('%s → %s', (text, lang) => {
    expect(detectLang(text)).toBe(lang);
  });
});

describe('a withdrawn answer is replaced in the visitor language', () => {
  it('Kazakh and English', () => {
    expect(safeAnswer([{ kind: 'mark', what: 'Х1' }], { cards: false, failedAction: false }, 'kk')).toBe('Каталогта мұндай марка жоқ.');
    expect(safeAnswer([{ kind: 'mark', what: 'Х1' }], { cards: false, failedAction: false }, 'en')).toMatch(/no such mark/);
  });
});

describe('a mark dictated in another language', () => {
  it('Kazakh numbers', () => {
    expect(normalizeSpoken('тэ эм елу алты')).toBe('тм 56');
    expect(findGoods('траверса тэ эм елу алты')[0].good.mark).toBe('ТМ-56');
  });
  it('English letters and numbers', () => {
    expect(findGoods('tee em fifty six')[0]?.good.mark ?? '').not.toBe('ТМ-16');
    expect(findGoods('TM fifty six')[0].good.mark).toBe('ТМ-56');
  });
});
