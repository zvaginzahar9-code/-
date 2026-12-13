import { describe, expect, it } from 'vitest';
import { handleStt, readTranscript, VOCABULARY } from '../server/stt.ts';
import { holdMs, TURN } from '../src/assistant/turn.ts';

const ENV = { GEMINI_API_KEY: 'test-key' };
const wav = (bytes = 8000) => {
  const b = new Uint8Array(44 + bytes);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x41, 0x56, 0x45], 8);
  return b;
};
const post = (body: Uint8Array<ArrayBuffer>, type = 'audio/wav') => new Request('http://localhost/api/stt', { method: 'POST', headers: { 'content-type': type, origin: 'http://localhost', host: 'localhost' }, body });
const ok = () => ({ ok: true, retryAfter: 0 });

describe('/api/stt', () => {
  it('sends the audio with the catalogue vocabulary and no fixed language, and returns text and language', async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const fetch = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return Response.json({ steps: [{ content: [{ type: 'text', text: 'Траверса ТМ-56, сорок штук', annotations: [{ language_code: 'ru' }, { language_code: 'ru' }] }] }] });
    }) as unknown as typeof globalThis.fetch;
    const res = await handleStt(post(wav()), { env: ENV, fetch, limit: ok });
    expect(await res.json()).toEqual({ text: 'Траверса ТМ-56, сорок штук', lang: 'ru' });
    const body = JSON.parse(String(sent!.init.body));
    expect(sent!.url).toMatch(/\/v1beta\/interactions$/);
    expect((sent!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    expect(body.model).toBe('gemini-transcribe-1');
    expect(body.input[0]).toMatchObject({ type: 'audio', mime_type: 'audio/wav' });
    expect(body.generation_config.transcription_config.language_codes).toEqual([]);
    expect(body.generation_config.transcription_config.custom_vocabulary).toContain('ТМ-56');
  });

  it('keeps the vocabulary within the API limit', () => {
    expect(VOCABULARY.length).toBeLessThanOrEqual(1000);
    expect(VOCABULARY).toContain('П110-2');
  });

  it('rejects what is not WAV audio, and works without a key only to say it is not configured', async () => {
    expect((await handleStt(post(new Uint8Array(9000)), { env: ENV, limit: ok })).status).toBe(400);
    expect((await handleStt(post(wav(), 'text/plain'), { env: ENV, limit: ok })).status).toBe(400);
    expect((await handleStt(post(wav()), { env: {}, limit: ok })).status).toBe(503);
    expect(await (await handleStt(new Request('http://localhost/api/stt'), { env: {} })).json()).toEqual({ configured: false });
  });

  it('takes the language most words are in', () => {
    expect(readTranscript({ steps: [{ content: [{ text: 'маған ТМ-56 керек', annotations: [{ language_code: 'kk-KZ' }, { language_code: 'kk' }, { language_code: 'ru' }] }] }] }).lang).toBe('kk');
  });
});

describe('end of a spoken turn', () => {
  it.each([
    ['нужна траверса ТМ-56 сорок штук', TURN.done],
    ['нужна траверса тэ эм', TURN.open],
    ['нужна траверса ТМ-56', TURN.number],
    ['траверса пятьдесят шесть и', TURN.open],
    ['ну', TURN.open],
    ['э-э', TURN.open],
    ['маған траверса керек және', TURN.open],
    ['I need forty', TURN.number],
    ['здравствуйте', TURN.short],
  ])('%s', (text, ms) => {
    expect(holdMs(text)).toBe(ms);
  });
});
