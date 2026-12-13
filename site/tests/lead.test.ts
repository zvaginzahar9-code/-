import { describe, expect, it } from 'vitest';
import { chunks, formatLead, handleLead, readLead } from '../server/lead.ts';

const env = { TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_CHAT_ID: '-100500', LEAD_SITE: 'energo.kz' };
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://x/api/lead', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const ok = () => ({ ok: true, retryAfter: 0 });

describe('requests for a quote', () => {
  it('sends one plain-text message to the sales chat', async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return Response.json({ ok: true });
    }) as unknown as typeof globalThis.fetch;
    const res = await handleLead(post({ name: 'Асель', phone: '+7 701 123 45 67', company: 'ТОО <b>Сеть</b>', message: 'Траверса (ТМ-56) — 40 шт', source: 'assistant', website: '' }), { env, fetch, limit: ok });
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe('https://api.telegram.org/bot123:abc/sendMessage');
    expect(sent[0].body.chat_id).toBe('-100500');
    expect(sent[0].body.parse_mode).toBeUndefined();
    const text = String(sent[0].body.text);
    expect(text).toContain('Заявка с сайта energo.kz (через ассистента)');
    expect(text).toContain('Телефон: +7 701 123 45 67');
    expect(text).toContain('Компания: ТОО <b>Сеть</b>');
    expect(text).toContain('Траверса (ТМ-56) — 40 шт');
  });

  it('checks name and phone, and quietly drops bots', async () => {
    expect(readLead({ name: '', phone: '+77011234567' })).toBe('name');
    expect(readLead({ name: 'А', phone: '123' })).toBe('phone');
    let calls = 0;
    const fetch = (async () => (calls++, Response.json({ ok: true }))) as unknown as typeof globalThis.fetch;
    const bot = await handleLead(post({ name: 'x', phone: '+77011234567', website: 'http://spam' }), { env, fetch, limit: ok });
    expect(bot.status).toBe(200);
    expect(calls).toBe(0);
    expect((await handleLead(post({ name: 'x', phone: '1' }), { env, fetch, limit: ok })).status).toBe(400);
  });

  it('lists positions and splits long requests within Telegram’s limit', () => {
    const lead = readLead({ name: 'А', phone: '+77011234567', items: Array.from({ length: 150 }, (_, i) => ({ mark: `ТМ-${i}`, name: 'Траверса для опор ВЛ 110 кВ', quantity: 4, unit: 'шт' })) });
    expect(typeof lead).toBe('object');
    const text = formatLead(lead as never, 'energo.kz');
    expect(text).toContain('Позиции (150):');
    const parts = chunks(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every(p => p.length <= 4000)).toBe(true);
    expect(parts.join('\n')).toBe(text);
  });

  it('is off without a bot, refuses other sites, and says why it did not send', async () => {
    expect(await (await handleLead(new Request('http://x/api/lead'), { env: {} })).json()).toEqual({ configured: false });
    expect(await (await handleLead(new Request('http://x/api/lead'), { env })).json()).toEqual({ configured: true });
    expect((await handleLead(post({ name: 'А', phone: '+77011234567' }, { 'sec-fetch-site': 'cross-site' }), { env, limit: ok })).status).toBe(403);
    const down = (async () => new Response('', { status: 500 })) as unknown as typeof globalThis.fetch;
    const res = await handleLead(post({ name: 'А', phone: '+77011234567' }), { env, fetch: down, limit: ok });
    expect(res.status).toBe(502);
    expect((await res.json()).message).toMatch(/не отправилась/);
  });
});
