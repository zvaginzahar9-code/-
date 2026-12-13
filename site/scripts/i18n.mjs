#!/usr/bin/env node
/**
 * Translations of the site: what the dictionaries lack, and filling the catalogue dictionary.
 *
 *   node scripts/i18n.mjs                 list untranslated page and interface text (exit 1 if any)
 *   node scripts/i18n.mjs --todo <file>   the same, written to <file> as JSON: { "kk": [...], "en": [...] }
 *   node --env-file=.env.local scripts/i18n.mjs --data
 *                                         translate the catalogue text the data dictionaries lack (Gemini)
 *
 * Page text comes from index.html walked in a real browser (src/i18n/dom.ts, the walk the page
 * itself does), interface text from t('…') calls in src/. The catalogue (products.json,
 * catalog.json) goes to public/i18n/data.<lang>.json; product names are translated by pattern
 * ("Траверса {M}"), so marks never pass through a translator.
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { walkText } from '../src/i18n/dom.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const LANGS = ['kk', 'en'];
const CYR = /[А-Яа-яЁё]/;
const args = process.argv.slice(2);
const readJson = async f => JSON.parse(await readFile(path.join(ROOT, f), 'utf8'));
const norm = s => s.replace(/[  \s]+/g, ' ').replace(/­/g, '').trim();

/** A Chromium of an older Playwright install, when the current one has not been downloaded. */
async function anyChromium() {
  const base = path.join(process.env.LOCALAPPDATA ?? path.join(process.env.HOME ?? '', '.cache'), 'ms-playwright');
  for (const d of (await readdir(base).catch(() => [])).filter(n => /^chromium-\d+$/.test(n)).sort().reverse()) {
    for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome']) {
      const f = path.join(base, d, exe);
      if (await readFile(f).then(() => true, () => false)) return f;
    }
  }
  throw new Error('no Chromium: run npx playwright install chromium');
}

/** Fragments of index.html, keyed as the page keys them. */
async function pageKeys() {
  const { chromium } = await import('playwright');
  const html = (await readFile(path.join(ROOT, 'index.html'), 'utf8')).replace(/<script\b[\s\S]*?<\/script>/g, '');
  const browser = await chromium.launch().catch(async () => chromium.launch({ executablePath: await anyChromium() }));
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    return await page.evaluate(src => {
      const walk = new Function(`return (${src})`)();
      const keys = new Set();
      walk(document.documentElement, (_el, key) => keys.add(key.startsWith('#text:') ? key.slice(6) : key), (_el, _n, key) => keys.add(key));
      return [...keys];
    }, walkText.toString());
  } finally {
    await browser.close();
  }
}

/** The text of a call's parentheses, from just after "(": quotes and nested calls are skipped over. */
function callArgs(src, from) {
  let depth = 1;
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return src.slice(from, i);
  }
  return '';
}

/**
 * Interface strings of the code: every Russian literal inside t(…), tx(…) and tk(…) — also the
 * branches of t(ok ? 'А' : 'Б') — and the progress labels the server sends (server/tools.ts).
 */
async function codeKeys() {
  const keys = new Set();
  const take = lit => {
    if (lit.includes('${')) return; // a template built around other t() calls: those are found on their own
    const s = lit.replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n');
    if (CYR.test(s)) keys.add(s);
  };
  const files = (await readdir(path.join(ROOT, 'src'), { recursive: true })).filter(f => /\.ts$/.test(f) && !f.includes('i18n'));
  for (const f of files) {
    const src = await readFile(path.join(ROOT, 'src', f), 'utf8');
    for (const m of src.matchAll(/\b(?:t|tx|tk)\(/g)) {
      const args = callArgs(src, m.index + m[0].length);
      if (/^\s*`[^`]*\$\{/.test(args)) throw new Error(`${f}: t(\`…\${…}…\`) — use {name} placeholders: ${args.slice(0, 60)}`);
      for (const lit of args.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) take(lit[2]);
    }
  }
  const tools = await readFile(path.join(ROOT, 'server', 'tools.ts'), 'utf8');
  for (const m of tools.matchAll(/\blabel: '((?:\\.|[^'\\])*)'/g)) take(m[1]);
  return [...keys];
}

async function checkUi() {
  const keys = [...new Set([...(await pageKeys()), ...(await codeKeys())])];
  const todo = {};
  for (const l of LANGS) {
    const dict = await readJson(`src/i18n/ui.${l}.json`);
    todo[l] = keys.filter(k => !(k in dict) && !(norm(k) in dict));
    const unused = Object.keys(dict).filter(k => !keys.includes(k));
    if (unused.length) console.log(`${l}: ${unused.length} unused`, unused.slice(0, 5));
  }
  const i = args.indexOf('--todo');
  if (i >= 0) await writeFile(args[i + 1], JSON.stringify(todo, null, 1));
  for (const l of LANGS) console.log(`${l}: ${keys.length - todo[l].length}/${keys.length} translated${todo[l].length ? `; missing e.g. ${JSON.stringify(todo[l].slice(0, 3))}` : ''}`);
  if (LANGS.some(l => todo[l].length)) process.exitCode = 1;
}

/* ───────────── catalogue ───────────── */

/** Every Russian catalogue fragment the site shows, product names as patterns. */
async function dataKeys() {
  const products = await readJson('src/data/products.json');
  const towers = await readJson('src/data/catalog.json');
  const keys = new Set();
  const add = s => s && CYR.test(s) && /[а-яё]{2,}/i.test(s) && keys.add(norm(s));
  for (const c of products.categories) {
    add(c.title);
    for (const g of c.groups) {
      add(g.title);
      for (const it of g.items) {
        add(it.mark && it.name.includes(it.mark) ? it.name.replace(it.mark, '{M}') : it.name);
        add(it.note);
        for (const t of it.tables ?? []) for (const row of t) for (const cell of row) add(cell?.t);
        if (it.sheet) { add(it.sheet.title); add(it.sheet.series); }
      }
    }
  }
  for (const t of towers) {
    for (const s of t.specs ?? []) { add(s.label); add(s.value); }
    add(t.wire);
    if (t.orig) { add(t.orig.title); add(t.orig.series); }
  }
  return [...keys];
}

const PROMPT = {
  kk: 'Kazakh (қазақ тілі, Cyrillic script, official technical style used in Kazakhstan)',
  en: 'English (technical English used in power engineering and steel structures)',
};

async function gemini(lang, batch, key) {
  const model = process.env.I18N_MODEL || 'gemini-3.8-flash';
  const instruction = `You translate a Kazakhstani steel-structures plant's product catalogue (power line towers, masts, lightning rods, substation portals, catenary poles, pile foundations, line hardware) from Russian into ${PROMPT[lang]}.
Rules:
- Return a JSON object mapping each given Russian string (unchanged, as the key) to its translation.
- Keep product marks, codes, steel grades and numbers exactly as written, in Cyrillic letters: П110-2, 2П220-3, 1У220-2, ТМ-56, МОГК-10, ПС-35, АС-300, С245, 09Г2С, КМ-9, 3.407.9-172, ЛЭП 96.01-23. Never transliterate a mark into Latin letters: 2П220-3 stays 2П220-3 (not 2P220-3), ПСТ-110 stays ПСТ-110 (not PST-110). The same in English text.
- "{M}" is a placeholder for a product mark: keep it exactly once, where the mark goes.
- Keep units and decimal commas as written (кВ → kV / кВ, мм → mm / мм, кг → kg / кг, м → m / м).
- Translate faithfully, no additions, no explanations. Keep HTML tags if any.
- Kazakh: use established Kazakh technical terms, the same everywhere: ЛЭП → ЭБЖ, ВЛ → ӘЖ, опора → тірек, мачта → мачта (not діңгек), молниеотвод → найзағайқағар, траверса → траверса, цинкование → мырыштау, оцинкованный → мырышталған, металлоконструкции → металл конструкциялары, подстанция → қосалқы станция, фундамент → іргетас, кронштейн → кронштейн, хомут → қамыт, ОРУ → АТҚ.
- English: power line (not transmission line, unless the source says so), crossarm for траверса, floodlight mast, lightning rod, catenary pole for опора контактной сети, pile cap for ростверк, hot-dip galvanizing.`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: instruction }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(batch) }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const text = body.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
  const out = JSON.parse(text);
  return Array.isArray(out) ? Object.fromEntries(batch.map((k, i) => [k, out[i]])) : out;
}

/* Latin letters that look like Cyrillic ones: a mark typed with them still reads the same */
const TWIN = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у' };
// material grades have English spellings of their own: steel 09G2S, bitumen lacquer BT-577
const fold = s => s.replace(/09G2S/g, '09Г2С').replace(/BT-577/g, 'БТ-577').replace(/[ABCEHKMOPTXaceopxy]/g, c => TWIN[c]).replace(/,\s+/g, ',');
/** product marks of a text: capitals with digits, "П110-2", "2П220-3", "ТМ-56", "С245" */
const marksOf = s => (s.match(/[А-ЯЁ]{1,6}\d*-?\d[\d,.\-А-ЯЁа-яё]*/g) ?? []).map(m => m.replace(/[.,]+$/, ''))
  // standards are written GOST, TU in English: their digits are checked, not their letters
  .filter(m => !/^(ГОСТ|ТУ|СТ|СНиП|СП|ОСТ)/.test(m));

/** A translation keeps every mark (in Cyrillic), number and placeholder of its source. */
export function sound(src, tr) {
  if (typeof tr !== 'string' || !tr.trim()) return false;
  if (src.includes('{M}') !== tr.includes('{M}')) return false;
  // the digits themselves, in any grouping: English writes 1,2 as 1.2 and 1 650 as 1,650; marks are checked whole below
  const nums = s => [...s.replace(/\D/g, '')].sort().join('');
  if (nums(src) !== nums(tr)) return false;
  const t = fold(tr);
  return marksOf(src).every(m => t.includes(m.replace(/,\s+/g, ',')));
}

async function fillData() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set (node --env-file=.env.local scripts/i18n.mjs --data)');
  const keys = await dataKeys();
  for (const lang of LANGS) {
    const file = path.join(ROOT, 'public', 'i18n', `data.${lang}.json`);
    let dict = {};
    try { dict = JSON.parse(await readFile(file, 'utf8')); } catch { /* first run */ }
    for (const k of Object.keys(dict)) if (!sound(k, dict[k])) delete dict[k];
    const missing = keys.filter(k => !(k in dict));
    console.log(`${lang}: ${keys.length - missing.length}/${keys.length} translated, ${missing.length} to go`);
    const todo = missing.slice(0, Number(process.env.I18N_LIMIT) || Infinity);
    // batches by size: long descriptions travel a few at a time
    const batches = [];
    let cur = [], size = 0;
    for (const k of todo) {
      if (cur.length && (size + k.length > 6000 || cur.length >= 60)) { batches.push(cur); cur = []; size = 0; }
      cur.push(k); size += k.length;
    }
    if (cur.length) batches.push(cur);
    let bad = 0;
    const save = () => writeFile(file, JSON.stringify(Object.fromEntries(Object.entries(dict).sort(([a], [b]) => a.localeCompare(b, 'ru'))), null, 0) + '\n');
    const queue = [...batches];
    const worker = async () => {
      for (let batch; (batch = queue.shift()); ) {
        let out;
        for (let attempt = 0; attempt < 3 && !out; attempt++) {
          try { out = await gemini(lang, batch, key); } catch (e) { console.warn(`  retry: ${e.message}`); await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); }
        }
        if (!out) continue;
        for (const k of batch) {
          if (sound(k, out[k])) dict[k] = norm(out[k]);
          else { bad++; if (process.env.I18N_DEBUG) console.log(`\n  ✗ ${k}\n    ${String(out[k])}`); }
        }
        process.stdout.write(`\r  ${lang}: ${Object.keys(dict).length}/${keys.length}`);
        await save(); // a quota cut short keeps what was done
      }
    };
    await Promise.all(Array.from({ length: Number(process.env.I18N_WORKERS) || 4 }, worker));
    await save();
    console.log(`\n  ${lang}: saved; ${bad} rejected (marks or numbers changed) — run again to retry them`);
  }
}

if (args.includes('--data')) await fillData();
else await checkUi();
