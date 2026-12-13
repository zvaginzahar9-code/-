import Anthropic from '@anthropic-ai/sdk';
import { clientKey, createRateLimiter, errorResponse, originAllowed, readConfig } from './http.ts';
import { readTranscript } from './stt.ts';
import { readSpec, SPEC_LIMITS } from './spec.ts';

/**
 * /api/spec — a buyer's list → catalogue positions.
 *
 * Tables and text (xlsx, docx, csv, txt) are read in the page; their rows come here as text and
 * are matched without any language model. A PDF or a photo of a list cannot be read that way:
 * its lines are taken out by the language model in use (Gemini or Claude; a local model cannot
 * read documents), and then matched the same way. The model only copies lines out of the file;
 * which product a line means is decided by the matcher.
 */

export interface SpecDeps {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  limit?: (key: string) => { ok: boolean; retryAfter: number };
  /** tests: the Anthropic client */
  anthropic?: Pick<Anthropic, 'messages'>;
}

/** a file sent for reading by the model: 3 MB, which stays within the platform's 4.5 MB body limit as base64 */
export const MAX_FILE_BYTES = 3_000_000;
const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const;
type FileType = (typeof FILE_TYPES)[number];

const runtimeEnv = () => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const perMinute = createRateLimiter(10, 60_000);
const perHour = createRateLimiter(60, 3_600_000);

const EXTRACT_PROMPT = `В файле — список изделий, которые нужны покупателю (спецификация, ведомость, заявка, письмо или фото такого списка).
Выпиши каждую позицию отдельно, в порядке файла: наименование с маркой ровно как написано (не исправляй и не дополняй), количество и единицу измерения, если они указаны.
Заголовки, итоги, реквизиты, подписи и прочий текст не выписывай. Если позиций нет — верни пустой список.
Ответ — только JSON: {"rows":[{"text":"…","quantity":число,"unit":"…"}]}; если количества или единицы нет — опусти это поле.`;

const SCHEMA = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, quantity: { type: 'number' }, unit: { type: 'string' } },
        required: ['text'],
      },
    },
  },
  required: ['rows'],
};

/** the rows the model copied out, as table rows for readSpec */
export function rowsFromModel(text: string): string[][] {
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    const rows = (JSON.parse(json) as { rows?: unknown }).rows;
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, SPEC_LIMITS.maxRows).flatMap(r => {
      const { text: t, quantity, unit } = (r ?? {}) as Record<string, unknown>;
      if (typeof t !== 'string' || !t.trim()) return [];
      return [[t, typeof quantity === 'number' && Number.isFinite(quantity) ? String(quantity) : '', typeof unit === 'string' ? unit : '']];
    });
  } catch {
    return [];
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function extractWithGemini(file: { mime: FileType; data: string }, env: Record<string, string | undefined>, doFetch: typeof fetch, signal: AbortSignal): Promise<string[][] | null> {
  const config = readConfig(env);
  const res = await doFetch(`${config.gemini.baseUrl.replace(/\/+$/, '')}/v1beta/interactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.apiKey! },
    body: JSON.stringify({
      model: env.SPEC_MODEL?.trim() || 'gemini-3.5-flash-lite',
      input: [{ type: file.mime === 'application/pdf' ? 'document' : 'image', data: file.data, mime_type: file.mime }, { type: 'text', text: EXTRACT_PROMPT }],
      response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA },
    }),
    signal,
    redirect: 'error',
  });
  if (!res.ok) {
    console.error(JSON.stringify({ evt: 'spec_error', provider: 'gemini', status: res.status }));
    return null;
  }
  return rowsFromModel(readTranscript(await res.json()).text);
}

async function extractWithClaude(file: { mime: FileType; data: string }, env: Record<string, string | undefined>, client: Pick<Anthropic, 'messages'>, signal: AbortSignal): Promise<string[][] | null> {
  const config = readConfig(env);
  const block: Anthropic.ContentBlockParam =
    file.mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.data } }
      : { type: 'image', source: { type: 'base64', media_type: file.mime, data: file.data } };
  const msg = await client.messages.create(
    { model: config.model, max_tokens: 8000, messages: [{ role: 'user', content: [block, { type: 'text', text: EXTRACT_PROMPT }] }] },
    { signal },
  );
  if (msg.stop_reason === 'refusal') return null;
  const text = msg.content.map(b => (b.type === 'text' ? b.text : '')).join('');
  return rowsFromModel(text);
}

export async function handleSpec(request: Request, deps: SpecDeps = {}): Promise<Response> {
  const env = deps.env ?? runtimeEnv();
  const config = readConfig(env);
  // documents can be read by the model when it is a cloud one
  const reader = config.provider === 'anthropic' && config.apiKey ? 'anthropic' : config.gemini.apiKey ? 'gemini' : null;
  if (request.method === 'GET') return Response.json({ documents: reader !== null }, { headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
  if (!originAllowed(request)) return errorResponse('forbidden');
  if (!request.headers.get('content-type')?.trim().toLowerCase().startsWith('application/json')) return errorResponse('bad_request');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_FILE_BYTES * 1.4 + 10_000) return errorResponse('bad_request');

  const key = clientKey(request);
  const gate = deps.limit ? deps.limit(key) : [perMinute(key), perHour(key)].find(r => !r.ok) ?? { ok: true, retryAfter: 0 };
  if (!gate.ok) return errorResponse('rate_limited', { 'Retry-After': String(gate.retryAfter) });

  let body: { rows?: unknown; file?: { mime?: unknown; data?: unknown } };
  try {
    body = JSON.parse(await request.text());
  } catch {
    return errorResponse('bad_request');
  }

  let rows: string[][];
  if (Array.isArray(body.rows)) {
    if (body.rows.length > SPEC_LIMITS.maxRows) return errorResponse('bad_request');
    rows = [];
    for (const r of body.rows) {
      if (!Array.isArray(r) || r.length > SPEC_LIMITS.maxCells || !r.every(c => typeof c === 'string' && c.length <= SPEC_LIMITS.maxCellChars)) return errorResponse('bad_request');
      rows.push(r as string[]);
    }
  } else if (body.file && typeof body.file.data === 'string' && FILE_TYPES.includes(body.file.mime as FileType)) {
    const file = { mime: body.file.mime as FileType, data: body.file.data };
    let size = 0;
    try {
      size = base64ToBytes(file.data).length;
    } catch {
      return errorResponse('bad_request');
    }
    if (!size || size > MAX_FILE_BYTES) return errorResponse('bad_request');
    if (!reader) return errorResponse('not_configured');
    const upstream = new AbortController();
    request.signal?.addEventListener('abort', () => upstream.abort(), { once: true });
    const timer = setTimeout(() => upstream.abort(), 50_000);
    try {
      const got =
        reader === 'gemini'
          ? await extractWithGemini(file, env, deps.fetch ?? fetch, upstream.signal)
          : await extractWithClaude(file, env, deps.anthropic ?? new Anthropic({ apiKey: config.apiKey!, maxRetries: 1 }), upstream.signal);
      if (!got) return errorResponse('provider');
      rows = got;
    } catch {
      return errorResponse(upstream.signal.aborted ? 'timeout' : 'unavailable');
    } finally {
      clearTimeout(timer);
    }
  } else {
    return errorResponse('bad_request');
  }

  return Response.json({ lines: readSpec(rows) }, { headers: { 'Cache-Control': 'no-store' } });
}
