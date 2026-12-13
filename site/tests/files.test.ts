import { describe, expect, it } from 'vitest';
import { crc32, zip } from '../src/assistant/docx.ts';
import { decodeText, looksLikeList, readDelimited, unzip } from '../src/assistant/files.ts';
import { buildLetter, formText } from '../src/assistant/letter.ts';
import type { SpecLine } from '../src/assistant/protocol.ts';

describe('reading files in the page', () => {
  it('splits CSV by the delimiter the file uses, quotes respected', () => {
    expect(readDelimited('Наименование;Кол-во\n"Траверса ТМ-56; оцинк.";40\nОпора П110-2;2')).toEqual([
      ['Наименование', 'Кол-во'],
      ['Траверса ТМ-56; оцинк.', '40'],
      ['Опора П110-2', '2'],
    ]);
    expect(readDelimited('Траверса ТМ-56 — 40 шт\nОпора П110-2 — 2 шт')).toEqual([['Траверса ТМ-56 — 40 шт'], ['Опора П110-2 — 2 шт']]);
  });

  it('reads Windows-1251 text saved by older software', () => {
    const cp1251 = new Uint8Array([0xd2, 0xf0, 0xe0, 0xe2, 0xe5, 0xf0, 0xf1, 0xe0, 0x20, 0xd2, 0xcc, 0x2d, 0x35, 0x36]);
    expect(decodeText(cp1251)).toBe('Траверса ТМ-56');
  });

  it('unpacks a ZIP archive (stored entries) back to its files', async () => {
    const data = new TextEncoder().encode('<x>привет</x>');
    const archive = zip([{ name: 'word/document.xml', data }, { name: 'other.bin', data: new Uint8Array([1, 2, 3]) }]);
    const files = await unzip(archive.buffer, n => n === 'word/document.xml');
    expect([...files.keys()]).toEqual(['word/document.xml']);
    expect(new TextDecoder().decode(files.get('word/document.xml'))).toBe('<x>привет</x>');
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('tells a pasted list from a question', () => {
    expect(looksLikeList('Траверса ТМ-56 — 40 шт\nОпора П110-2 — 2 шт\nТМ-36 — 10 шт')).toBe(true);
    expect(looksLikeList('Какие опоры есть на 110 кВ?')).toBe(false);
    expect(looksLikeList('Здравствуйте\nНужна помощь\nс выбором')).toBe(false);
  });
});

describe('the letter to the company', () => {
  const lines: SpecLine[] = [
    { source: 'Траверса ТМ-56', status: 'found', slug: 'hardware-tm-56', mark: 'ТМ-56', name: 'Траверса ТМ-56', candidates: [], quantity: 40, unit: 'шт' },
    { source: 'Изделие XYZ-999', status: 'missing', slug: null, mark: null, name: null, candidates: [], quantity: 1, unit: null },
  ];
  it('lists the found positions, the rest separately, and leaves the buyer data blank', () => {
    const { body } = buildLetter(lines, new Date(2026, 11, 12));
    expect(body).toContain('1. Траверса ТМ-56 (марка ТМ-56) — 40 шт.');
    expect(body).toContain('2. Изделие XYZ-999 — 1 шт.');
    expect(body).toContain('Кому: ТОО «Энергоконструкция»');
    expect(body).toContain('[ФИО, должность]');
    expect(body).toContain('12.12.2026');
  });
  it('a short version for the site form', () => {
    expect(formText(lines)).toBe('Траверса ТМ-56 (ТМ-56) — 40 шт.\nИзделие XYZ-999 — 1 шт. (нет в каталоге сайта / уточнить марку)');
  });
  it('adds up the same product named in two rows', () => {
    const twice: SpecLine[] = [lines[0], { ...lines[0], source: 'Траверса ТН-56', quantity: 10 }];
    expect(buildLetter(twice).body).toContain('1. Траверса ТМ-56 (марка ТМ-56) — 50 шт.');
    expect(twice[0].quantity).toBe(40); // the table rows are left as they are
  });
});
