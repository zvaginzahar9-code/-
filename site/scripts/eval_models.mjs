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
const draft = out => out.events.findLast(e => e.t === 'inquiry')?.draft;
const actions = out => out.events.filter(e => e.t === 'action').map(e => e.action);
const spotIn = (out, anchor) => actions(out).some(a => a.kind === 'spot' && a.anchor === anchor);
const opened = (out, cat, group) => actions(out).some(a => a.kind === 'items' && a.cat === cat && (group === undefined || a.group === group));
/** the answer asks the visitor to choose: a question mark, or «уточните / какой нужен» without one */
const asks = out => /\?|уточните|уточнить|какой (?:именно|нужен)|какая (?:именно|нужна)|which one|please specify|нақтылаңыз/i.test(said(out));
const qty = (d, mark, q) => !!d && d.items.some(i => i.mark === mark && i.quantity === q);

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
    pass: o => !draft(o) && asks(o),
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
  // what the assistant does on the page by itself (points 2–4 of the plan)
  {
    name: 'адрес → место на странице',
    turn: { content: 'Где вы находитесь?' },
    pass: o => spotIn(o, 'contacts') && /Караганд/.test(said(o)),
  },
  {
    name: 'сертификаты → место на странице',
    turn: { content: 'Есть сертификаты качества?' },
    pass: o => actions(o).some(a => a.kind === 'spot') && /9001|1090/.test(said(o)),
  },
  {
    name: 'что есть для подстанции → раздел открыт',
    turn: { content: 'Что у вас есть для подстанции?' },
    pass: o => ['portals', 'lightning', 'masts'].some(c => opened(o, c)),
  },
  {
    name: 'покажите МОГК → серия открыта',
    turn: { content: 'Покажите молниеотводы МОГК' },
    pass: o => opened(o, 'lightning', 'lightning-4'),
  },
  {
    name: 'список из 9 позиций → черновик сразу',
    turn: { content: 'Нужно для объекта: ТМ-1 10 шт, ТМ-2 5 шт, ТН-12 4 шт, ОГ-1 6 шт, Х-1 20 шт, КМ-1 8 шт, ПС-110 2 шт, МОГК-20 1 шт, ПМС-21 2 шт. Подготовьте заявку.' },
    // the 7 certain positions are drafted at once; ОГ-1 and ПС-110 are asked about, not guessed
    pass: o => {
      const d = draft(o);
      return ['ТМ-1:10', 'ТМ-2:5', 'ТН-12:4', 'Х-1:20', 'КМ-1:8', 'МОГК-20:1', 'ПМС-21:2'].every(p => qty(d, ...p.split(':').map((v, i) => (i ? Number(v) : v)))) && !d.items.some(i => i.mark === 'ОГ-1' || i.mark === 'ПС-110') && asks(o);
    },
  },
  {
    name: 'сравни, открой и заявка (3 шага)',
    turn: { content: 'Сравни П110-2, П110-4 и У110-2, открой сравнение на странице и подготовь заявку на 10 штук П110-2' },
    pass: o => has(o, 'compare') && actions(o).some(a => a.kind === 'compare') && qty(draft(o), 'П110-2', 10),
  },
  {
    name: 'заявка, одна позиция неясна → черновик + вопрос',
    turn: { content: 'Составь заявку: ТМ-56 — 40 шт, ТН-12 — 20 шт, ПС-110 — 2 шт' },
    pass: o => qty(draft(o), 'ТМ-56', 40) && qty(draft(o), 'ТН-12', 20) && asks(o),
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
  const out = { text: '', events: [], first: 0, shown: 0 };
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
      } else if (e.t !== 'status') {
        out.events.push(e);
        if (['goods', 'good', 'details', 'products', 'compare', 'action', 'inquiry'].includes(e.t)) out.shown ||= Date.now() - t0;
      }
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
  const showns = [];
  const failed = [];
  // ONLY=подстанц,МОГК runs only the scenarios whose name contains one of these words
  for (const s of SCENARIOS.filter(s => !process.env.ONLY || process.env.ONLY.split(',').some(w => s.name.includes(w)))) {
    const out = await turn(provider, model, [{ role: 'user', ...s.turn }]);
    const ok = !out.error && s.pass(out);
    if (ok) passed++;
    times.push(out.ms);
    if (out.first) firsts.push(out.first);
    if (out.shown) showns.push(out.shown);
    if (!ok) failed.push(s.name);
    log(`${ok ? '✓' : '✗'} ${s.name}  (${(out.ms / 1000).toFixed(1)} с${out.shown ? `, на экране через ${(out.shown / 1000).toFixed(1)} с` : ''})`);
    if (!ok) log(`    [${out.events.map(e => e.t === 'action' ? `action:${e.action.kind}` : e.t === 'done' ? `done:${e.stop}` : e.t).join(' ')}] ${out.error ?? ''}${out.text.slice(0, 220).replace(/\n/g, ' ')}${goodsMarks(out).length ? `  [карточки: ${goodsMarks(out).slice(0, 4).join(', ')}]` : ''}`);
  }
  const price = PRICE[model];
  const cost = price ? ((usage.in * price[0] + usage.out * price[1]) / 1e6 / SCENARIOS.length) * 1000 : null;
  const median = a => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
  summary.push({ target, passed, total: SCENARIOS.length, median: median(times), first: median(firsts), shown: median(showns), cost, tokens: Math.round((usage.in + usage.out) / SCENARIOS.length), failed });
}

log(`\n${'─'.repeat(70)}\nмодель | пройдено | медиана ответа | результат на экране | первые слова | токенов на ответ | $ за 1000 ответов`);
for (const r of summary) log(`${r.target} | ${r.passed}/${r.total} | ${(r.median / 1000).toFixed(1)} с | ${(r.shown / 1000).toFixed(1)} с | ${(r.first / 1000).toFixed(1)} с | ${r.tokens} | ${r.cost == null ? '—' : r.cost.toFixed(2)}${r.failed.length ? `\n    не прошли: ${r.failed.join('; ')}` : ''}`);
