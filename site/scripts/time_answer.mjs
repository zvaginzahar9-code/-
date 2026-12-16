// Time to the first product card and to the first word of the answer, through the real handler.
//   ASSISTANT_PROVIDER=gemini node --env-file=.env.local scripts/time_answer.mjs      (ASSISTANT_INSTANT=0 — without the instant answer)
import { handle } from '../server/handler.ts';
const parseEvents = s => ({ events: s.split('\n').filter(l => l.startsWith('data:')).map(l => { try { return JSON.parse(l.slice(5)); } catch { return null; } }).filter(Boolean) });
const qs = ['Нужна траверса ТМ-56', 'сколько весит П110-2', 'пэ эс сто десять пять', 'Где вы находитесь?'];
for (const q of qs) {
  const t0 = performance.now();
  const req = new Request('https://site.example/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: q }] }) });
  const res = await handle(req, { env: process.env, limit: () => ({ ok: true, retryAfter: 0 }) });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let card = null, word = null, text = '';
  for (;;) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true });
    const { events } = parseEvents(buf); const ms = Math.round(performance.now() - t0);
    if (card === null && events.some(e => e.t === 'goods' && e.items.length || e.t === 'details' || e.t === 'products')) card = ms;
    if (word === null && events.some(e => e.t === 'text')) word = ms;
    text = events.filter(e => e.t === 'text').map(e => e.d).join(''); }
  console.log(`${q.padEnd(26)} карточка: ${card === null ? '—' : card + ' мс'}  первое слово: ${word} мс  всего: ${Math.round(performance.now() - t0)} мс\n   ${text.replace(/\s+/g, ' ').slice(0, 160)}`);
}
