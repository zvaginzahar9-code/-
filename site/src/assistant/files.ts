import { tk } from '../i18n/i18n';
/**
 * Reading a buyer's file in the page. Tables and text (xlsx, docx, csv, tsv, txt) are read here,
 * without libraries: xlsx and docx are ZIP archives of XML, unpacked with the browser's own
 * DecompressionStream. Their rows go to /api/spec as text. A PDF or a photo of a list is sent as
 * it is, for the language model to copy its lines out (spec-handler.ts).
 */

export type FileRead = { rows: string[][] } | { file: { mime: string; data: string } } | { error: string };

const MAX_TABLE_BYTES = 10_000_000;
/** matches MAX_FILE_BYTES on the server */
const MAX_DOCUMENT_BYTES = 3_000_000;
const MAX_ROWS = 300;
const MAX_CELLS = 30;
const MAX_CELL = 300;

export const ACCEPT = '.xlsx,.docx,.csv,.tsv,.txt,.pdf,.png,.jpg,.jpeg,.webp';

/* ───────────── ZIP ───────────── */

/** The archive's files by name; only the entries asked for are inflated. */
export async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  const v = new DataView(buf);
  const bytes = new Uint8Array(buf);
  // the end-of-central-directory record is within the last 64 KiB
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const utf8 = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= buf.byteLength; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out.set(name, data.slice());
    else if (method === 8) out.set(name, await inflate(data));
  }
  return out;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const xml = (bytes: Uint8Array | undefined) => (bytes ? new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml') : null);
const textOf = (el: Element, tag: string) => [...el.getElementsByTagName(tag)].map(t => t.textContent ?? '').join('');

/* ───────────── xlsx ───────────── */

const colIndex = (ref: string) => {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, n => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const shared = xml(files.get('xl/sharedStrings.xml'));
  const strings = shared ? [...shared.getElementsByTagName('si')].map(si => textOf(si, 't')) : [];
  const sheets = [...files.keys()].filter(n => n.startsWith('xl/worksheets/')).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const rows: string[][] = [];
  for (const name of sheets) {
    const doc = xml(files.get(name));
    if (!doc) continue;
    for (const row of doc.getElementsByTagName('row')) {
      const cells: string[] = [];
      for (const c of row.getElementsByTagName('c')) {
        const i = colIndex(c.getAttribute('r') ?? '');
        if (i >= MAX_CELLS) continue;
        const t = c.getAttribute('t');
        const raw = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const value = t === 's' ? (strings[Number(raw)] ?? '') : t === 'inlineStr' ? textOf(c, 't') : raw;
        cells[i] = value.slice(0, MAX_CELL);
      }
      const filled = Array.from(cells, c => c ?? '');
      if (filled.some(c => c.trim())) rows.push(filled);
      if (rows.length >= MAX_ROWS) return rows;
    }
  }
  return rows;
}

/* ───────────── docx ───────────── */

export async function readDocx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, n => n === 'word/document.xml');
  const doc = xml(files.get('word/document.xml'));
  if (!doc) return [];
  const rows: string[][] = [];
  const body = doc.getElementsByTagName('w:body')[0];
  if (!body) return rows;
  // in document order: table rows as cells, other paragraphs as one-cell rows
  const walk = (el: Element) => {
    for (const child of el.children) {
      if (rows.length >= MAX_ROWS) return;
      if (child.tagName === 'w:tbl') {
        for (const tr of child.getElementsByTagName('w:tr')) {
          const cells = [...tr.getElementsByTagName('w:tc')].slice(0, MAX_CELLS).map(tc => [...tc.getElementsByTagName('w:p')].map(p => textOf(p, 'w:t')).join(' ').slice(0, MAX_CELL));
          if (cells.some(c => c.trim())) rows.push(cells);
          if (rows.length >= MAX_ROWS) return;
        }
      } else if (child.tagName === 'w:p') {
        const t = textOf(child, 'w:t').trim();
        if (t) rows.push([t.slice(0, MAX_CELL)]);
      } else walk(child);
    }
  };
  walk(body);
  return rows;
}

/* ───────────── text ───────────── */

/** UTF-8, or Windows-1251 for files saved by older Russian software */
export function decodeText(bytes: Uint8Array): string {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  const broken = (utf8.match(/�/g) ?? []).length;
  if (broken > 2 && broken > utf8.length / 200) {
    try {
      return new TextDecoder('windows-1251').decode(bytes);
    } catch {
      /* the browser lacks the decoder */
    }
  }
  return utf8.replace(/^﻿/, '');
}

/** CSV/TSV with the delimiter the file uses (; , or tab), quotes respected; plain text: one line per row */
export function readDelimited(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, MAX_ROWS);
  const sample = lines.slice(0, 20).join('\n');
  const counts = { '\t': (sample.match(/\t/g) ?? []).length, ';': (sample.match(/;/g) ?? []).length, ',': (sample.match(/,(?!\d)/g) ?? []).length };
  // a delimiter that occurs at least once per line on average
  const [best, times] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const delim = times >= Math.min(lines.length, 20) ? best : null;
  if (!delim) return lines.map(l => [l.slice(0, MAX_CELL)]);
  return lines.map(line => {
    const cells: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = !quoted;
      } else if (ch === delim && !quoted) {
        cells.push(cur);
        cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    return cells.slice(0, MAX_CELLS).map(c => c.trim().slice(0, MAX_CELL));
  });
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const DOC_TYPES: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** A file chosen by the visitor → rows to match, or the document to have read on the server. */
export async function readFile(file: File): Promise<FileRead> {
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (ext === 'xls' || ext === 'doc') return { error: tk('Старый формат Excel/Word не читается. Сохраните файл как .xlsx или .docx (или PDF) и приложите снова.') };
  if (DOC_TYPES[ext]) {
    if (file.size > MAX_DOCUMENT_BYTES) return { error: tk('Файл больше 3 МБ. Сожмите его или сохраните список в Excel или Word.') };
    return { file: { mime: DOC_TYPES[ext], data: toBase64(new Uint8Array(await file.arrayBuffer())) } };
  }
  if (file.size > MAX_TABLE_BYTES) return { error: tk('Файл больше 10 МБ — слишком большой для списка изделий.') };
  try {
    const buf = await file.arrayBuffer();
    let rows: string[][];
    if (ext === 'xlsx') rows = await readXlsx(buf);
    else if (ext === 'docx') rows = await readDocx(buf);
    else if (ext === 'csv' || ext === 'tsv' || ext === 'txt' || ext === '') rows = readDelimited(decodeText(new Uint8Array(buf)));
    else return { error: tk('Этот формат не поддерживается. Подойдут Excel (.xlsx), Word (.docx), CSV, текст, PDF или фото списка.') };
    if (!rows.length) return { error: tk('В файле не нашлось текста.') };
    return { rows };
  } catch {
    return { error: tk('Не удалось прочитать файл. Проверьте, что он не повреждён и не защищён паролем.') };
  }
}

/** A pasted list: several lines, most of them with a mark or a quantity */
export function looksLikeList(text: string): boolean {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 3) return false;
  const marked = lines.filter(l => /[\p{L}]{1,6}\s?-?\d/u.test(l)).length;
  return marked >= Math.max(3, Math.ceil(lines.length * 0.6));
}
