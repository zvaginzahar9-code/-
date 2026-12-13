import { detectLang, type Lang } from '../src/assistant/lang.ts';
import { clientKey, createRateLimiter, errorResponse, originAllowed, readConfig } from './http.ts';
import { goods } from './products.ts';

/**
 * /api/stt — speech to text for the assistant's microphone. The page sends one stretch of speech
 * (16 kHz mono WAV, cut at a pause); the server has it transcribed by Gemini Transcribe and
 * returns the text and its language. The catalogue's marks go along as a custom vocabulary, so
 * "ПС110-5В" or "ТМ-56" come back as marks rather than as similar-sounding words. The language is
 * detected by the model (no language is fixed), so the visitor may speak Russian, Kazakh, English
 * or switch between them. Audio is not stored.
 */

export interface SttDeps {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  limit?: (key: string) => { ok: boolean; retryAfter: number };
}

/** 45 s of 16 kHz 16-bit mono */
export const MAX_AUDIO_BYTES = 1_500_000;
const MIN_AUDIO_BYTES = 3_200; // 0.1 s

const runtimeEnv = () => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const perMinute = createRateLimiter(40, 60_000);
const perHour = createRateLimiter(600, 3_600_000);

/**
 * Words the recogniser should prefer: every distinct mark of the site (the lineup first), the
 * names of product types and the company's name. The API takes up to 1000 terms.
 */
export const VOCABULARY: string[] = (() => {
  const out = new Set<string>(['Энергоконструкция', 'траверса', 'тросостойка', 'оголовок', 'молниеотвод', 'прожекторная мачта', 'портал ОРУ', 'кронштейн', 'ригель', 'ростверк', 'свая', 'анкерно-угловая', 'промежуточная', 'киловольт']);
  const ordered = [...goods.filter(g => g.kind === 'tower'), ...goods.filter(g => g.kind === 'item')];
  for (const g of ordered) {
    if (out.size >= 1000) break;
    if (/\d/.test(g.mark) && g.mark.length <= 24) out.add(g.mark);
  }
  return [...out];
})();

export function sttSettings(env: Record<string, string | undefined>) {
  const mode = env.STT_MODE?.trim().toLowerCase();
  return {
    model: env.STT_MODEL?.trim() || 'gemini-transcribe-1',
    mode: mode === 'verbatim' ? 'verbatim' : 'smart',
  } as const;
}

/** the transcript and the language most of its words are in */
export function readTranscript(data: unknown): { text: string; lang: Lang | null } {
  const steps = (data as { steps?: { content?: { type?: string; text?: string; annotations?: { language_code?: string }[] }[] }[] })?.steps ?? [];
  const parts: string[] = [];
  const langs = new Map<string, number>();
  for (const step of steps) {
    for (const c of step.content ?? []) {
      if (typeof c.text !== 'string') continue;
      parts.push(c.text);
      for (const a of c.annotations ?? []) {
        const code = a.language_code?.toLowerCase().slice(0, 2);
        if (code) langs.set(code, (langs.get(code) ?? 0) + 1);
      }
    }
  }
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  const top = [...langs].sort((a, b) => b[1] - a[1])[0]?.[0];
  const lang: Lang | null = top === 'ru' || top === 'kk' || top === 'en' ? top : detectLang(text);
  return { text, lang };
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const isWav = (b: Uint8Array) => b.length > 44 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45;

export async function handleStt(request: Request, deps: SttDeps = {}): Promise<Response> {
  const env = deps.env ?? runtimeEnv();
  const config = readConfig(env);
  const apiKey = config.gemini.apiKey;
  if (request.method === 'GET') return Response.json({ configured: !!apiKey }, { headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
  if (!originAllowed(request)) return errorResponse('forbidden');
  if (!request.headers.get('content-type')?.trim().toLowerCase().startsWith('audio/wav')) return errorResponse('bad_request');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_AUDIO_BYTES) return errorResponse('bad_request');

  const key = clientKey(request);
  const gate = deps.limit ? deps.limit(key) : [perMinute(key), perHour(key)].find(r => !r.ok) ?? { ok: true, retryAfter: 0 };
  if (!gate.ok) return errorResponse('rate_limited', { 'Retry-After': String(gate.retryAfter) });

  let audio: Uint8Array;
  try {
    audio = new Uint8Array(await request.arrayBuffer());
  } catch {
    return errorResponse('bad_request');
  }
  if (audio.length < MIN_AUDIO_BYTES || audio.length > MAX_AUDIO_BYTES || !isWav(audio)) return errorResponse('bad_request');
  if (!apiKey) return errorResponse('not_configured');

  const { model, mode } = sttSettings(env);
  const doFetch = deps.fetch ?? fetch;
  const upstream = new AbortController();
  request.signal?.addEventListener('abort', () => upstream.abort(), { once: true });
  const timer = setTimeout(() => upstream.abort(), 25_000);
  try {
    const res = await doFetch(`${config.gemini.baseUrl.replace(/\/+$/, '')}/v1beta/interactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model,
        input: [{ type: 'audio', data: toBase64(audio), mime_type: 'audio/wav' }],
        // no language codes: the model detects the language, including a switch mid-phrase
        generation_config: { transcription_config: { language_codes: [], custom_vocabulary: VOCABULARY, mode } },
      }),
      signal: upstream.signal,
      redirect: 'error',
    });
    if (!res.ok) {
      console.error(JSON.stringify({ evt: 'stt_error', status: res.status, model }));
      return errorResponse(res.status === 429 ? 'rate_limited' : 'provider');
    }
    const { text, lang } = readTranscript(await res.json());
    return Response.json({ text, lang }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return errorResponse(upstream.signal.aborted ? 'timeout' : 'unavailable');
  } finally {
    clearTimeout(timer);
  }
}
