/**
 * The text of the site's page, cut into the blocks a visitor reads (a heading, a paragraph, a list
 * item, a fact), each with the address of its element on the page. The assistant searches these
 * blocks and can scroll the page to the one that answers the question.
 *
 * The address is structural — the block's section, a selector and its number among the section's
 * elements that match it — because the page in Kazakh or English has the same elements with other
 * text (src/i18n/dom.ts swaps only the content). scripts/site_index.mjs writes the result to
 * src/data/site.json; tests/site.test.ts fails when that file is older than index.html.
 *
 * No dependencies: a small tokenizer that is enough for the site's own, well-formed markup.
 */

export interface SitePart {
  /** stable within one build: "<anchor>-<k>" */
  id: string;
  /** id of the section element or of its heading: the block's section is the closest section/footer */
  anchor: string;
  /** the section's title as on the page */
  section: string;
  /** the nearest heading above the block within its section (the section title if none) */
  heading: string;
  text: string;
  /** a selector inside the section ... */
  sel: string;
  /** ... and the block's number among the section's elements that match it, from 0 */
  n: number;
}

/** elements whose text is read as one block */
const BLOCKS = new Set(['h1', 'h2', 'h3', 'p', 'li']);
/** elements whose content is not page text for a reader */
const SKIP = new Set(['svg', 'canvas', 'script', 'style', 'template', 'form', 'button', 'noscript', 'table']);
/** markup inside a sentence; any other tag also separates words ("<dt>18</dt><dd>лет</dd>" → "18 лет") */
const INLINE = new Set(['b', 'i', 'em', 'strong', 'sup', 'sub', 'span', 'a', 'abbr', 'wbr']);
const VOID = new Set(['img', 'input', 'br', 'hr', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'track']);

const ENTITIES: Record<string, string> = { nbsp: ' ', thinsp: ' ', ensp: ' ', emsp: ' ', shy: '', amp: '&', quot: '"', lt: '<', gt: '>', laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
const tidy = (s: string) => decode(s).replace(/­/g, '').replace(/[\s  ]+/g, ' ').trim();

const attr = (attrs: string, name: string): string | null => {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[1] ?? m[2] ?? '') : null;
};

interface Frame {
  tag: string;
  cls: string | null;
  hidden: boolean;
  block: { text: string; nested: boolean; sel: string; n: number } | null;
}

export function indexPage(html: string): SitePart[] {
  const out: SitePart[] = [];
  const stack: Frame[] = [];
  let inPage = 0; // inside <main> or <footer>
  let section: { anchor: string; title: string; heading: string; counts: Map<string, number>; k: number } | null = null;
  let sectionDepth = -1;

  const token = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m: RegExpExecArray | null; (m = token.exec(html)); ) {
    const [, closing, rawTag, attrs = '', selfClosing, text] = m;
    if (text !== undefined) {
      if (stack.some(f => f.hidden)) continue;
      for (const f of stack) if (f.block) f.block.text += text;
      continue;
    }
    if (!rawTag) continue; // a comment
    const tag = rawTag.toLowerCase();
    // a labelled span ("<span class=\"ftr__k\">Телефон</span>+7…") is a word of its own too
    if (!INLINE.has(tag) || (tag === 'span' && !closing && attr(attrs, 'class'))) for (const f of stack) if (f.block) f.block.text += ' ';

    if (closing) {
      // close up to the matching element (the site's markup is well formed; this only guards a slip)
      let i = stack.length - 1;
      while (i >= 0 && stack[i].tag !== tag) i--;
      if (i < 0) continue;
      while (stack.length > i) {
        const f = stack.pop()!;
        if (f.tag === 'span' && f.cls) for (const p of stack) if (p.block) p.block.text += ' ';
        if (f.tag === 'main' || f.tag === 'footer') inPage--;
        if (f.block && section && !f.hidden) {
          const value = tidy(f.block.text);
          if (value && !f.block.nested) {
            if (f.tag === 'h2' || f.tag === 'h3' || f.tag === 'h1') section.heading = value;
            if (!section.title && (f.tag === 'h1' || f.tag === 'h2')) section.title = value;
            out.push({ id: `${section.anchor}-${section.k++}`, anchor: section.anchor, section: section.title, heading: section.heading || section.title, text: value, sel: f.block.sel, n: f.block.n });
          }
          // the parent block holds a block of its own: it is not read as one piece
          if (value) for (const p of stack) if (p.block) p.block.nested = true;
        }
        if (stack.length === sectionDepth) {
          section = null;
          sectionDepth = -1;
        }
      }
      continue;
    }

    const cls = attr(attrs, 'class')?.trim().split(/\s+/)[0] || null;
    const parent = stack[stack.length - 1];
    const hidden = (parent?.hidden ?? false) || attr(attrs, 'aria-hidden') === 'true' || /(?:^|\s)hidden(?:[\s=]|$)/i.test(attrs) || SKIP.has(tag);
    if (tag === 'main' || tag === 'footer') inPage++;

    if (inPage > 0 && (tag === 'section' || tag === 'footer') && !section) {
      const anchor = attr(attrs, 'id') ?? attr(attrs, 'aria-labelledby');
      if (anchor) {
        section = { anchor, title: '', heading: '', counts: new Map(), k: 0 };
        sectionDepth = stack.length;
      }
    }

    // every element of the section is counted under its selector, hidden ones too: the page's
    // querySelectorAll counts them all the same
    let block: Frame['block'] = null;
    if (section && stack.length > sectionDepth) {
      // an element matches both "p.x" and ".parent > p": it is counted under each, as the page counts it
      const own = cls ? `${tag}.${cls}` : null;
      const child = parent?.cls ? `.${parent.cls} > ${tag}` : null;
      const count = (s: string | null) => {
        if (!s) return -1;
        const n = section!.counts.get(s) ?? 0;
        section!.counts.set(s, n + 1);
        return n;
      };
      const nOwn = count(own);
      const nChild = count(child);
      const sel = own ?? child;
      if (sel) {
        const n = own ? nOwn : nChild;
        const isBlock = BLOCKS.has(tag) || (tag === 'div' && parent?.tag === 'dl');
        // a live region ("112 из 112") is rewritten by the page's scripts: its text is not the page's
        if (isBlock && !hidden && attr(attrs, 'aria-live') === null) block = { text: '', nested: false, sel, n };
      }
    }
    if (VOID.has(tag) || selfClosing) continue;
    stack.push({ tag, cls, hidden, block });
  }
  // a block above its section's first heading ("50+" above "лет защиты от коррозии") and a section
  // without a heading (the footer) take the title the section ends up with
  const titles = new Map<string, string>();
  for (const p of out) if (p.section && !titles.has(p.anchor)) titles.set(p.anchor, p.section);
  for (const p of out) {
    const title = titles.get(p.anchor) ?? UNTITLED[p.anchor] ?? '';
    p.section ||= title;
    p.heading ||= title;
  }
  return out;
}

/** titles of the sections that have no heading on the page */
const UNTITLED: Record<string, string> = { contacts: 'Контакты' };
