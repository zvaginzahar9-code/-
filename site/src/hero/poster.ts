/**
 * The first screen's drawing of the tower — the stage the page opens on.
 *
 * It lives in the entry chunk on its own (no GSAP, no i18n): the elevation is drawn and starts
 * drawing itself the moment the page appears, together with the title, instead of a second later
 * when the whole bundle has arrived. src/hero/hero.ts takes the same drawing over for the scroll.
 */
import { isNarrow, reducedMotion } from '../core/env';
import { buildTower, elevationPath, DEFAULT_TOWER, halfWidth } from '../tower/model';

export interface HeroLayout {
  w: number;
  h: number;
  /** px per metre */
  scale: number;
  /** tower axis x, ground y (px, stage coordinates) */
  axisX: number;
  groundY: number;
}


export function heroLayout(stage: HTMLElement): HeroLayout {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const narrow = isNarrow();
  // phone: the title owns the top ~42% of the screen, the tower stands below it
  const towerPx = narrow ? h * 0.36 : h * 0.74;
  const scale = towerPx / DEFAULT_TOWER.height;
  return {
    w,
    h,
    scale,
    axisX: narrow ? w * 0.62 : w * 0.66,
    groundY: narrow ? h * 0.8 : h * 0.9,
  };
}

const SVGNS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const n = document.createElementNS(SVGNS, tag);
  for (const k in attrs) n.setAttribute(k, String(attrs[k]));
  parent?.appendChild(n);
  return n;
}

/** Elevation drawing with dimension lines; doubles as the no-WebGL fallback. */
export function drawPoster(svg: SVGSVGElement, L: HeroLayout) {
  svg.innerHTML = '';
  svg.setAttribute('viewBox', `0 0 ${L.w} ${L.h}`);
  const members = buildTower(DEFAULT_TOWER, isNarrow() ? 0.85 : 1);
  const g = el('g', { class: 'members' }, svg);
  // one path per height band so the intro can draw bottom → top
  const bands = 14;
  for (let b = 0; b < bands; b++) {
    const part = members.filter(m => m.order >= b / bands && m.order < (b + 1) / bands + (b === bands - 1 ? 1 : 0));
    el('path', { d: elevationPath(part, L.scale, L.axisX, L.groundY), 'data-band': b }, g);
  }
  // dimension lines (labels only, as on a typical drawing — the tower is a generic illustration)
  const dims = el('g', { class: 'dims' }, svg);
  const H = DEFAULT_TOWER.height * L.scale;
  const left = L.axisX - (halfWidth(DEFAULT_TOWER, 0) + 4.2) * L.scale;
  const dl = (d: string) => el('path', { d, class: 'dimline' }, dims);
  dl(`M${left} ${L.groundY}V${L.groundY - H}M${left - 6} ${L.groundY}h12M${left - 6} ${L.groundY - H}h12`);
  dl(`M${left + 6} ${L.groundY - H}H${L.axisX - 4}`);
  const t1 = el('text', { x: left - 12, y: L.groundY - H / 2, 'text-anchor': 'middle', transform: `rotate(-90 ${left - 12} ${L.groundY - H / 2})` }, dims);
  t1.textContent = 'H';
  const armY = L.groundY - DEFAULT_TOWER.arms[0].y * L.scale;
  const left2 = left + 22;
  dl(`M${left2} ${L.groundY}V${armY}M${left2 - 5} ${armY}h10M${left2 + 6} ${armY}H${L.axisX - halfWidth(DEFAULT_TOWER, DEFAULT_TOWER.arms[0].y) * L.scale - 4}`);
  const t2 = el('text', { x: left2 - 9, y: L.groundY - (L.groundY - armY) / 2, 'text-anchor': 'middle', transform: `rotate(-90 ${left2 - 9} ${L.groundY - (L.groundY - armY) / 2})` }, dims);
  t2.textContent = 'h';
  const bw = halfWidth(DEFAULT_TOWER, 0) * L.scale;
  const by = L.groundY + 22;
  dl(`M${L.axisX - bw} ${L.groundY + 4}V${by + 6}M${L.axisX + bw} ${L.groundY + 4}V${by + 6}M${L.axisX - bw} ${by}H${L.axisX + bw}`);
  const t3 = el('text', { x: L.axisX, y: by + 16, 'text-anchor': 'middle' }, dims);
  t3.textContent = 'L';
  // ground line
  el('path', { d: `M${L.axisX - 220} ${L.groundY}H${L.axisX + 220}`, class: 'dimline' }, dims);
  return { members: g, dims };
}

export type Poster = ReturnType<typeof drawPoster>;

/** The drawing as it stands on the page; hero.ts redraws it on resize. */
export const heroPoster: { layout: HeroLayout; poster: Poster } | null = (() => {
  const svg = document.querySelector<SVGSVGElement>('[data-hero-poster]');
  const stage = svg?.closest<HTMLElement>('.hero__stage');
  if (!svg || !stage) return null;
  const layout = heroLayout(stage);
  return { layout, poster: drawPoster(svg, layout) };
})();

/** When the page-load drawing is over (performance.now() time): the moment for heavier work. */
export let introEnds = performance.now();

/**
 * Page-load moment: the elevation draws itself bottom → top, then the dimension lines appear.
 * In Kazakh or English the page is hidden until it has been translated (lang.js), so the drawing
 * waits for that too — otherwise it would be over before anyone saw it.
 */
function intro() {
  if (!heroPoster || reducedMotion) return;
  const paths = [...heroPoster.poster.members.querySelectorAll<SVGPathElement>('path')];
  const lens = paths.map(p => p.getTotalLength());
  paths.forEach((p, i) => {
    p.style.strokeDasharray = `${lens[i]}`;
    p.style.strokeDashoffset = `${lens[i]}`;
  });
  const dims = heroPoster.poster.dims as SVGGElement;
  const play = () => {
    const ease = 'cubic-bezier(0.45, 0, 0.55, 1)'; // power2.inOut
    paths.forEach((p, i) => {
      p.style.strokeDashoffset = '0';
      p.animate([{ strokeDashoffset: lens[i] }, { strokeDashoffset: 0 }], { duration: 800, delay: i * 35, easing: ease, fill: 'backwards' });
    });
    dims.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 700, fill: 'backwards' });
    introEnds = performance.now() + 800 + paths.length * 35;
  };
  const html = document.documentElement;
  if (!html.classList.contains('i18n-wait')) return play();
  const mo = new MutationObserver(() => {
    if (html.classList.contains('i18n-wait')) return;
    mo.disconnect();
    play();
  });
  mo.observe(html, { attributes: true, attributeFilter: ['class'] });
}

intro();
