/**
 * Finding the text of a page that needs translating. The same walk serves the page (which swaps
 * the text) and scripts/i18n.mjs (which lists what the dictionaries still lack), so both see the
 * very same keys. Self-contained on purpose: the script runs it inside a browser as is.
 *
 * A unit of translation is an element whose content is text with inline markup only
 * (<b>, <br>, <span>…): a sentence split by a bold word is translated whole. Its key is the
 * element's HTML with spaces evened out; the translation is HTML with the same markup.
 */
export function walkText(root: Element, onBlock: (el: Element, key: string) => void, onAttr: (el: Element, name: string, key: string) => void) {
  const INLINE = new Set(['B', 'I', 'EM', 'STRONG', 'SMALL', 'SUP', 'SUB', 'BR', 'SPAN', 'A', 'ABBR', 'WBR']);
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'svg', 'SVG', 'CANVAS', 'TEMPLATE']);
  const ATTRS = ['placeholder', 'aria-label', 'alt', 'title', 'data-word', 'content'];
  const norm = (s: string) => s.replace(/&nbsp;|&thinsp;|[\u00a0\u2009\s]+/g, ' ').replace(/&shy;|\u00ad/g, '').replace(/ +/g, ' ').trim();
  const cyr = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/;
  const inlineOnly = (el: Element): boolean => [...el.children].every(c => INLINE.has(c.tagName) && inlineOnly(c));
  // text of its own, or no child elements: a sentence. Only elements inside (a menu of links, a
  // button around a label): each of them is a unit. data-i18n-whole keeps a title split into lines whole.
  const ownText = (el: Element) => [...el.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim());
  const isUnit = (el: Element) => inlineOnly(el) && (ownText(el) || !el.children.length || el.hasAttribute('data-i18n-whole'));
  const visit = (el: Element) => {
    if (el.hasAttribute('data-i18n-skip')) return;
    for (const name of ATTRS) {
      const v = el.getAttribute(name);
      if (v && cyr.test(v)) onAttr(el, name, norm(v));
    }
    if (SKIP.has(el.tagName)) return;
    if (el !== root && isUnit(el)) {
      const key = norm(el.innerHTML);
      if (cyr.test(key)) onBlock(el, key);
      // attributes of the inline children (aria-label on a link inside a sentence)
      for (const c of el.querySelectorAll('*')) for (const name of ATTRS) {
        const v = c.getAttribute(name);
        if (v && cyr.test(v)) onAttr(c, name, norm(v));
      }
      return;
    }
    for (const c of [...el.children]) visit(c);
    // loose text between block children: "<p><b>12</b> из 112</p>" is a block, but text next to a <div> is not
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3 && cyr.test(n.textContent ?? '')) onBlock(el, `#text:${norm(n.textContent ?? '')}`);
    }
  };
  visit(root);
}
