import { describe, expect, it } from 'vitest';
import { anthropicExtras, createAnthropicClient } from '../server/anthropic.ts';
import { readConfig } from '../server/http.ts';
import { createOpenAIClient } from '../server/openai.ts';
import { runTurn } from '../server/orchestrator.ts';
import type { ServerEvent } from '../src/assistant/protocol.ts';

describe('Claude', () => {
  it('Sonnet 5.5: thinking off between tools, server-side fallbacks on', () => {
    expect(anthropicExtras('claude-sonnet-5-5')).toEqual({ thinking: { type: 'between_tools' }, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    expect(anthropicExtras('claude-opus-5-5')).toEqual({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    expect(anthropicExtras('claude-haiku-5-5')).toEqual({ thinking: { type: 'disabled' } });
  });

  it('sends the request through the beta endpoint with the extras', () => {
    let sent: Record<string, unknown> = {};
    const sdk = { beta: { messages: { stream: (p: Record<string, unknown>) => ((sent = p), { on() {}, finalMessage: async () => ({}) }) } } };
    createAnthropicClient({ apiKey: 'k', sdk: sdk as never }).messages.stream({ model: 'claude-sonnet-5-5', max_tokens: 10, messages: [] });
    expect(sent).toMatchObject({ model: 'claude-sonnet-5-5', fallbacks: 'default', thinking: { type: 'between_tools' } });
  });

  it('is the default Anthropic model, as asked', () => {
    expect(readConfig({ ASSISTANT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' }).model).toBe('claude-sonnet-5-5');
    expect(readConfig({ ASSISTANT_PROVIDER: 'openai', OPENAI_API_KEY: 'k' })).toMatchObject({ provider: 'openai', configured: true });
  });
});

const sse = (events: object[]) => new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });

describe('OpenAI (Responses API)', () => {
  it('runs a tool, continues the same response with its result, and streams the answer', async () => {
    const bodies: Record<string, unknown>[] = [];
    const replies = [
      sse([
        { type: 'response.created', response: { id: 'resp_1' } },
        { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_1', name: 'find_products', arguments: '{"query":"тэ эм пятьдесят шесть"}' } },
        { type: 'response.completed', response: { id: 'resp_1', status: 'completed', usage: { input_tokens: 900, output_tokens: 20 } } },
      ]),
      sse([
        { type: 'response.created', response: { id: 'resp_2' } },
        { type: 'response.output_text.delta', delta: 'Нашёл траверсу ' },
        { type: 'response.output_text.delta', delta: 'ТМ-56.' },
        { type: 'response.completed', response: { id: 'resp_2', status: 'completed', usage: { input_tokens: 1200, output_tokens: 8 } } },
      ]),
    ];
    const fetch = (async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return replies.shift()!;
    }) as unknown as typeof globalThis.fetch;
    const events: ServerEvent[] = [];
    await runTurn({ client: createOpenAIClient({ apiKey: 'k', fetch }), model: 'gpt-6.1-terra', effort: 'low', history: [{ role: 'user', content: 'траверса тэ эм пятьдесят шесть' }], emit: e => events.push(e) });
    const goods = events.find(e => e.t === 'goods') as Extract<ServerEvent, { t: 'goods' }>;
    expect(goods.items[0].mark).toBe('ТМ-56');
    expect(events.filter(e => e.t === 'text').map(e => (e as { d: string }).d).join('')).toBe('Нашёл траверсу ТМ-56.');
    expect(bodies[1]).toMatchObject({ previous_response_id: 'resp_1', input: [{ type: 'function_call_output', call_id: 'call_1' }] });
    expect(bodies[0]).toMatchObject({ reasoning: { effort: 'low' }, stream: true });
  });
});

/** a Russian message gets no language note: only, at most, the site's note about the product it already found */
function expectRussianOnly(content: string, said: string) {
  expect(content.endsWith(said)).toBe(true);
  expect(content).not.toMatch(/\[Interface: the visitor|\[Интерфейс: келуші/);
}

describe('answer language', () => {
  it('tells the model the language of the last message, not of earlier ones', async () => {
    let body: { input: { role: string; content: string }[] } = { input: [] };
    const fetch = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return sse([{ type: 'response.output_text.delta', delta: 'Yes.' }, { type: 'response.completed', response: { id: 'r', status: 'completed' } }]);
    }) as unknown as typeof globalThis.fetch;
    const history = [
      { role: 'user' as const, content: 'Do you make cross-arms?' },
      { role: 'assistant' as const, content: 'Yes.' },
      { role: 'user' as const, content: 'Do you make the TM-56 cross-arm?' },
    ];
    await runTurn({ client: createOpenAIClient({ apiKey: 'k', fetch }), model: 'm', effort: 'low', history, emit: () => {} });
    expect(body.input[2].content).toMatch(/^\[Interface: the visitor writes in English/);
    expect(body.input[0].content).toBe('Do you make cross-arms?');
    await runTurn({ client: createOpenAIClient({ apiKey: 'k', fetch }), model: 'm', effort: 'low', history: [{ role: 'user', content: 'Нужна траверса ТМ-56' }], emit: () => {} });
    expectRussianOnly(body.input[0].content, 'Нужна траверса ТМ-56');
  });

  it('answers a message without words of its own in the language of the page', async () => {
    let body: { input: { role: string; content: string }[] } = { input: [] };
    const fetch = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return sse([{ type: 'response.output_text.delta', delta: 'Ok.' }, { type: 'response.completed', response: { id: 'r', status: 'completed' } }]);
    }) as unknown as typeof globalThis.fetch;
    const run = (content: string, pageLang: 'ru' | 'kk' | 'en') => runTurn({ client: createOpenAIClient({ apiKey: 'k', fetch }), model: 'm', effort: 'low', history: [{ role: 'user', content }], pageLang, emit: () => {} });
    await run('П110-2', 'en');
    expect(body.input[0].content).toMatch(/^\[Interface: the visitor writes in English/);
    await run('П110-2', 'kk');
    expect(body.input[0].content).toMatch(/^\[Интерфейс: келуші қазақша/);
    // the visitor's own words win over the page
    await run('Нужна траверса ТМ-56', 'en');
    expectRussianOnly(body.input[0].content, 'Нужна траверса ТМ-56');
  });
});
