/**
 * The company name at the foot of the page as a winter poster (src/season/winter.ts): one line
 * across the full width, tall like the ELTO mark. The font is fitted to the width (in any language), then the letters are stretched upward;
 * the stretch is kept in data-stretch for the scenes drawn over the name.
 */
import { ScrollTrigger, lenis } from '../core/smooth';

/** how many times taller than wide-fitted letters are */
export const STRETCH = 3;

export function fitWordmark(el: HTMLElement, stretch = Number(new URLSearchParams(location.search).get('stretch')) || STRETCH) {
  el.style.fontSize = ''; el.style.transform = ''; el.style.marginBottom = '';
  const room = el.clientWidth;
  const was = el.style.width;
  el.style.width = 'max-content';
  const needed = el.getBoundingClientRect().width;
  el.style.width = was;
  if (!room || !needed) return;
  el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * (room / needed)}px`;
  // the stretch is a transform, so the room it takes below is added as margin
  const h = el.offsetHeight;
  el.style.transform = `scaleY(${stretch})`;
  el.style.marginBottom = `calc(${(h * (stretch - 1)).toFixed(1)}px + 0.06em)`;
  el.dataset.stretch = String(stretch);
  // the page got taller or shorter: the smooth scroll and the scroll animations measure it again
  lenis?.resize();
  ScrollTrigger.refresh();
}
