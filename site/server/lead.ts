import { clientKey, createRateLimiter, errorResponse, originAllowed } from './http.ts';

/**
 * POST /api/lead — delivers a request for a quote to the sales department's Telegram chat.
 * The page sends the buyer's details and, when the assistant prepared them, the positions;
 * the server formats one message and sends it with the company's bot. The bot token and the
 * chat are read on the server only. Several sites of one group can send to the same chat:
 * `LEAD_SITE` names the site in every message.
 * GET /api/lead — whether delivery is configured, so the form knows whether to offer it.
 */

export interface LeadDeps {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  limit?: (key: string) => { ok: boolean; retryAfter: number };
}

export interface LeadItem {
  mark: string;
  name?: string;
  quantity: number;
  unit?: string;
}

export interface Lead {
  name: string;
  phone: string;
  company?: string;
  email?: string;
  message?: string;
  items?: LeadItem[];
  /** form | assistant */
  source?: string;
  /** the page the request was sent from */
  page?: string;
}

const MAX_BODY_BYTES = 40_000;
/** Telegram takes up to 4096 characters in one message */
const MESSAGE_CHARS = 4000;
const perHour = createRateLimiter(8, 3_600_000);
const perDay = createRateLimiter(30, 86_400_000);
const runtimeEnv = () => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

const failed = (status: number, message: string) => Response.json({ error: 'not_sent', message }, { status, headers: { 'Cache-Control': 'no-store' } });
const NOT_SENT = 'Заявка не отправилась. Позвоните нам или скопируйте текст заявки.';

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '');

/** The request as the server accepts it, or the reason it is refused. */
export function readLead(body: unknown): Lead | string {
  if (!body || typeof body !== 'object') return 'no body';
  const b = body as Record<string, unknown>;
  // a field people do not see: bots fill it in
  if (clean(b.website, 200)) return 'honeypot';
  const name = clean(b.name, 120);
  const phone = clean(b.phone, 40);
  if (!name) return 'name';
  if (phone.replace(/\D/g, '').length < 10) return 'phone';
  const items: LeadItem[] = [];
  if (Array.isArray(b.items)) {
    for (const raw of b.items.slice(0, 200)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const mark = clean(r.mark, 60);
      const quantity = typeof r.quantity === 'number' && Number.isFinite(r.quantity) && r.quantity > 0 ? Math.min(r.quantity, 1e7) : 0;
      if (!mark || !quantity) continue;
      items.push({ mark, quantity, ...(clean(r.name, 160) ? { name: clean(r.name, 160) } : {}), ...(clean(r.unit, 12) ? { unit: clean(r.unit, 12) } : {}) });
    }
  }
  const lead: Lead = { name, phone, items };
  for (const [key, max] of [['company', 160], ['email', 120], ['message', 6000], ['source', 20], ['page', 300]] as const) {
    const v = clean(b[key], max);
    if (v) lead[key] = v;
  }
  return lead;
}

/** The message the sales department reads. Plain text: nothing the visitor wrote is parsed as markup. */
export function formatLead(lead: Lead, site: string, now = new Date()): string {
  const when = now.toLocaleString('ru-RU', { timeZone: 'Asia/Almaty', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const lines = [
    `Заявка с сайта ${site}${lead.source === 'assistant' ? ' (через ассистента)' : ''}`,
    when,
    '',
    `Имя: ${lead.name}`,
    `Телефон: ${lead.phone}`,
  ];
  if (lead.company) lines.push(`Компания: ${lead.company}`);
  if (lead.email) lines.push(`E-mail: ${lead.email}`);
  if (lead.items?.length) {
    lines.push('', `Позиции (${lead.items.length}):`);
    lead.items.forEach((it, i) => lines.push(`${i + 1}. ${it.mark}${it.name ? ` — ${it.name}` : ''} — ${it.quantity} ${it.unit ?? 'шт'}`));
  }
  if (lead.message) lines.push('', lead.message);
  if (lead.page) lines.push('', `Страница: ${lead.page}`);
  return lines.join('\n');
}

/** Long requests go out as several messages, cut at line ends. */
export function chunks(text: string, size = MESSAGE_CHARS): string[] {
  const out: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    for (let piece = line; ; ) {
      const head = piece.slice(0, size);
      if (current && current.length + 1 + head.length > size) {
        out.push(current);
        current = '';
      }
      current = current ? `${current}\n${head}` : head;
      piece = piece.slice(size);
      if (!piece) break;
    }
  }
  if (current) out.push(current);
  return out;
}

export function leadConfig(env: Record<string, string | undefined>) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim() || null;
  const chat = env.TELEGRAM_CHAT_ID?.trim() || null;
  return { configured: !!token && !!chat, token, chat, site: env.LEAD_SITE?.trim() || 'Энергоконструкция' };
}

export async function handleLead(request: Request, deps: LeadDeps = {}): Promise<Response> {
  const env = deps.env ?? runtimeEnv();
  const config = leadConfig(env);
  if (request.method === 'GET') return Response.json({ configured: config.configured }, { headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
  if (!originAllowed(request)) return errorResponse('forbidden');
  if (!config.configured) return failed(503, NOT_SENT);
  const key = clientKey(request);
  for (const limit of deps.limit ? [deps.limit] : [perHour, perDay]) {
    const r = limit(key);
    if (!r.ok) return errorResponse('rate_limited', { 'Retry-After': String(r.retryAfter) });
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return errorResponse('bad_request');
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return errorResponse('bad_request');
  }
  const lead = readLead(body);
  // a bot that filled the hidden field is told it succeeded and is not delivered
  if (lead === 'honeypot') return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  if (typeof lead === 'string') return Response.json({ error: 'bad_request', field: lead }, { status: 400, headers: { 'Cache-Control': 'no-store' } });

  const doFetch = deps.fetch ?? fetch;
  try {
    for (const text of chunks(formatLead(lead, config.site))) {
      const res = await doFetch(`https://api.telegram.org/bot${config.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: config.chat, text, link_preview_options: { is_disabled: true } }),
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (!res.ok) {
        console.log(JSON.stringify({ evt: 'lead_failed', status: res.status }));
        return failed(502, NOT_SENT);
      }
    }
  } catch {
    console.log(JSON.stringify({ evt: 'lead_failed', status: 0 }));
    return failed(502, NOT_SENT);
  }
  console.log(JSON.stringify({ evt: 'lead_sent', source: lead.source ?? 'form', items: lead.items?.length ?? 0 }));
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
