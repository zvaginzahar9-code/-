import { describe, expect, it } from 'vitest';
import { buildLetter, filledLetter } from '../src/assistant/letter.ts';
import { readLine, readRow, readSpec } from '../server/spec.ts';
import { handleSpec, rowsFromModel } from '../server/spec-handler.ts';

describe('a line of a list', () => {
  it.each([
    ['1. Траверса ТМ-56 — 40 шт.', 'Траверса ТМ-56', 40, 'шт'],
    ['Опора П110-2 2 компл', 'Опора П110-2', 2, 'компл'],
    ['ТМ-56 - 40', 'ТМ-56', 40, null],
    ['ТМ-56; 40', 'ТМ-56', 40, null],
    ['Металлоконструкции 2,5 т', 'Металлоконструкции', 2.5, 'т'],
    ['Свая С 35', 'Свая С 35', null, null],
    ['ТМ-56', 'ТМ-56', null, null],
  ])('%s', (line, text, quantity, unit) => {
    expect(readLine(line)).toEqual({ text, quantity, unit });
  });

  it('a table row: row number, name, unit and quantity in their own cells', () => {
    expect(readRow(['3', 'Траверса ТМ-56', 'шт.', '40'])).toEqual({ text: 'Траверса ТМ-56', quantity: 40, unit: 'шт' });
    expect(readRow(['Опора П110-2', '2 компл.'])).toEqual({ text: 'Опора П110-2', quantity: 2, unit: 'компл' });
  });
});

describe('a whole list', () => {
  it('skips the header and the total, finds what is certain and asks about the rest', () => {
    const lines = readSpec([
      ['Заявка на металлоконструкции'],
      ['№', 'Наименование', 'Ед. изм.', 'Кол-во'],
      ['1', 'Траверса ТМ-56', 'шт', '40'],
      ['2', 'Опора ПС110-5В', 'шт', '6'],
      ['3', 'Траверса ТН-56', 'шт', '10'],
      ['4', 'Изделие XYZ-999', 'шт', '1'],
      ['', 'Итого', '', '57'],
    ]);
    expect(lines.map(l => [l.status, l.mark ?? l.source, l.quantity])).toEqual([
      ['found', 'ТМ-56', 40],
      ['found', 'ПС110-5В', 6],
      ['choose', 'Траверса ТН-56', 10],
      ['missing', 'Изделие XYZ-999', 1],
    ]);
    expect(lines[2].candidates.map(c => c.mark)).toContain('ТМ-56');
  });
});

describe('/api/spec', () => {
  const req = (body: unknown) => new Request('http://localhost/api/spec', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost', host: 'localhost' }, body: JSON.stringify(body) });
  const ok = () => ({ ok: true, retryAfter: 0 });

  it('matches rows read in the page, without a model', async () => {
    const res = await handleSpec(req({ rows: [['Траверса ТМ-56', '40 шт']] }), { env: {}, limit: ok });
    const { lines } = await res.json();
    expect(lines[0]).toMatchObject({ status: 'found', mark: 'ТМ-56', quantity: 40, unit: 'шт' });
  });

  it('has a PDF read by Gemini, which only copies the lines out', async () => {
    let body: Record<string, unknown> = {};
    const fetch = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return Response.json({ steps: [{ content: [{ type: 'text', text: '{"rows":[{"text":"Траверса ТМ-56","quantity":40,"unit":"шт"}]}' }] }] });
    }) as unknown as typeof globalThis.fetch;
    const res = await handleSpec(req({ file: { mime: 'application/pdf', data: btoa('%PDF-1.4 test') } }), { env: { GEMINI_API_KEY: 'k' }, fetch, limit: ok });
    const { lines } = await res.json();
    expect(lines[0]).toMatchObject({ status: 'found', mark: 'ТМ-56', quantity: 40 });
    expect((body.input as { type: string }[])[0].type).toBe('document');
  });

  it('says documents cannot be read when no cloud model is configured', async () => {
    expect((await handleSpec(req({ file: { mime: 'application/pdf', data: btoa('x') } }), { env: {}, limit: ok })).status).toBe(503);
    expect(await (await handleSpec(new Request('http://localhost/api/spec'), { env: {} })).json()).toEqual({ documents: false });
  });

  it('rejects oversized or malformed rows', async () => {
    expect((await handleSpec(req({ rows: [[1, 2]] }), { env: {}, limit: ok })).status).toBe(400);
    expect((await handleSpec(req({ rows: Array(301).fill(['x']) }), { env: {}, limit: ok })).status).toBe(400);
  });

  it('reads the model JSON even with text around it', () => {
    expect(rowsFromModel('Вот: {"rows":[{"text":"ТМ-56","quantity":4}]}')).toEqual([['ТМ-56', '4', '']]);
    expect(rowsFromModel('нет json')).toEqual([]);
  });
});

describe('the letter as the sales department receives it', () => {
  it('drops blanks the buyer left empty and keeps what they filled in', () => {
    const { body } = buildLetter([{ source: 'ТМ-56 40 шт', status: 'found', slug: 's', mark: 'ТМ-56', name: 'Траверса', quantity: 40, unit: 'шт', candidates: [] } as never], new Date(2026, 11, 12));
    const edited = body.replace('[объект, город]', 'ВЛ 110 кВ, Караганда');
    const out = filledLetter(edited);
    expect(out).not.toMatch(/\[/);
    expect(out).toContain('Объект и адрес поставки: ВЛ 110 кВ, Караганда');
    expect(out).toContain('1. Траверса (марка ТМ-56) — 40 шт.');
    expect(out).not.toContain('Желаемый срок поставки');
    expect(out).not.toMatch(/\n{3}/);
  });
});
