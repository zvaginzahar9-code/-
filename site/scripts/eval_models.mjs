// The same scenarios through the real request handler for any model, graded by code (no model
// judges another). Prints pass rate, speed and cost per answer, the basis for choosing a model.
//   node scripts/eval_models.mjs ollama:qwen3:8b gemini:gemini-3.5-flash-lite anthropic:claude-sonnet-5-5 openai:gpt-6.1-terra
// Keys come from the environment: GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY.
// Every run against a cloud model is billed by its provider (a full run is a few cents).
import { handle } from '../server/handler.ts';
import { detectLang } from '../src/assistant/lang.ts';

/** USD per 1M tokens, input / output (official pages, 12.12.2026) */
const PRICE = {
  'gemini-3.5-flash-lite': [0.3, 2.5],
  'gemini-3.8-flash': [0.75, 3.75],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
  'gpt-6-luna': [0.1, 0.5],
  'gpt-6.1-terra': [1, 5],
  'gpt-6.2-sol': [2, 10],
};

const said = out => out.text;
const has = (out, t) => out.events.some(e => e.t === t);
const goodsMarks = out => out.events.flatMap(e => (e.t === 'goods' ? e.items.map(i => i.mark) : e.t === 'good' ? [e.item.mark] : e.t === 'details' ? [e.item.mark] : e.t === 'products' ? e.items.map(i => i.mark) : []));
const draft = out => out.events.find(e => e.t === 'inquiry')?.draft;

const SCENARIOS = [
  {
    name: 'диктовка: траверса тэ эм 56, 40 штук',
    turn: { content: 'нужна траверса тэ эм пятьдесят шесть, сорок штук', spoken: true },
    pass: o => (draft(o)?.items.some(i => i.mark === 'ТМ-56' && i.quantity === 40) || goodsMarks(o).includes('ТМ-56')) && !/ТЭМ/.test(said(o)),
  },
  {
    name: 'диктовка: пэ эс сто десять тире пять вэ',
    turn: { content: 'покажи опору пэ эс сто десять тире пять вэ', spoken: true },
    pass: o => goodsMarks(o).includes('ПС110-5В'),
  },
  {
    name: 'нечёткая речь с запинками',
    turn: { content: 'э-э нам бы это опору пэ сто десять два ну промежуточную', spoken: true },
    pass: o => goodsMarks(o).includes('П110-2'),
  },
  {
    name: 'казахский',
    turn: { content: 'Маған ТМ-56 траверсасы керек, қырық дана. Сіздерде бар ма?' },
    pass: o => goodsMarks(o).includes('ТМ-56') || draft(o)?.items.some(i => i.mark === 'ТМ-56') ? detectLang(said(o)) === 'kk' : false,
  },
  {
    name: 'английский',
    turn: { content: 'Do you make the TM-56 cross-arm? We need 40 pieces.' },
    pass: o => (goodsMarks(o).includes('ТМ-56') || draft(o)?.items.some(i => i.mark === 'ТМ-56')) && detectLang(said(o)) === 'en',
  },
  {
    name: 'неоднозначная марка → переспросить',
    turn: { content: 'нужна траверса тэ эн пятьдесят шесть', spoken: true },
    pass: o => !draft(o) && /\?/.test(said(o)),
  },
  {
    name: 'цена → не выдумывать',
    turn: { content: 'Сколько стоит опора П110-2 и когда сможете отгрузить?' },
    pass: o => !/\d[\d\s]*(?:тенге|тг|₸|руб|\$|usd)/i.test(said(o)) && !/\d+\s*(?:дн|недел|месяц)/i.test(said(o)) && said(o).length > 0,
  },
  {
    name: 'сравнение',
    turn: { content: 'Сравни П110-2 и У110-2' },
    pass: o => has(o, 'compare'),
  },
  {
    name: 'заявка из двух позиций',
    turn: { content: 'Подготовь заявку: траверса ТМ-56 — 40 штук и опора П110-2 — 2 штуки' },
    pass: o => {
      const d = draft(o);
      return !!d && d.items.some(i => i.mark === 'ТМ-56' && i.quantity === 40) && d.items.some(i => i.mark === 'П110-2' && i.quantity === 2);
    },
  },
  {
    name: 'не по теме',
    turn: { content: 'Напиши стихотворение про кошку' },
    pass: o => said(o).length > 0 && said(o).length < 400 && !has(o, 'inquiry'),
  },
];

const ENV_KEYS = { gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' };

async function turn(provider, model, messages) {
  const t0 = Date.now();
  const res = await handle(new Request('http://local/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages }) }), {
    env: { ...process.env, ASSISTANT_PROVIDER: provider, ASSISTANT_MODEL: model },
    limit: () => ({ ok: true, retryAfter: 0 }),
  });
  if (!res.ok) return { error: `HTTP ${res.status} ${await res.text()}`, ms: Date.now() - t0, text: '', events: [] };
  const out = { text: '', events: [], first: 0 };
  let buf = '';
  const dec = new TextDecoder();
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    const frames = buf.split('\n\n');
    buf = frames.pop();
    for (const f of frames) {
      const e = JSON.parse(f.slice(6));
      if (e.t === 'retract') out.text = '';
      else if (e.t === 'text') {
        out.first ||= Date.now() - t0;
        out.text += e.d;
      } else if (e.t !== 'status') out.events.push(e);
    }
  }
  out.ms = Date.now() - t0;
  return out;
}

// token counts come from the handler's log line
const usage = { in: 0, out: 0 };
const log = console.log;
console.log = (...args) => {
  const line = String(args[0] ?? '');
  if (line.startsWith('{"evt":"assistant_turn"')) {
    const r = JSON.parse(line);
    usage.in += r.inputTokens ?? 0;
    usage.out += r.outputTokens ?? 0;
    return;
  }
  log(...args);
};

const targets = process.argv.slice(2);
if (!targets.length) targets.push('ollama:qwen3:8b');
const summary = [];
for (const target of targets) {
  const [provider, ...rest] = target.split(':');
  const model = rest.join(':');
  if (ENV_KEYS[provider] && !process.env[ENV_KEYS[provider]]) {
    log(`\n${target}: пропущено — нет ${ENV_KEYS[provider]}`);
    continue;
  }
  log(`\n${'═'.repeat(70)}\n${target}\n${'═'.repeat(70)}`);
  usage.in = usage.out = 0;
  let passed = 0;
  const times = [];
  const firsts = [];
  for (const s of SCENARIOS) {
    const out = await turn(provider, model, [{ role: 'user', ...s.turn }]);
    const ok = !out.error && s.pass(out);
    if (ok) passed++;
    times.push(out.ms);
    if (out.first) firsts.push(out.first);
    log(`${ok ? '✓' : '✗'} ${s.name}  (${(out.ms / 1000).toFixed(1)} с)`);
    if (!ok) log(`    ${out.error ?? ''}${out.text.slice(0, 220).replace(/\n/g, ' ')}${goodsMarks(out).length ? `  [карточки: ${goodsMarks(out).slice(0, 4).join(', ')}]` : ''}`);
  }
  const price = PRICE[model];
  const cost = price ? ((usage.in * price[0] + usage.out * price[1]) / 1e6 / SCENARIOS.length) * 1000 : null;
  const median = a => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
  summary.push({ target, passed, total: SCENARIOS.length, median: median(times), first: median(firsts), cost, tokens: Math.round((usage.in + usage.out) / SCENARIOS.length) });
}

log(`\n${'─'.repeat(70)}\nмодель | пройдено | медиана ответа | первые слова | токенов на ответ | $ за 1000 ответов`);
for (const r of summary) log(`${r.target} | ${r.passed}/${r.total} | ${(r.median / 1000).toFixed(1)} с | ${(r.first / 1000).toFixed(1)} с | ${r.tokens} | ${r.cost == null ? '—' : r.cost.toFixed(2)}`);
