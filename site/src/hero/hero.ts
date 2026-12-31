import { ScrollTrigger, gsap } from '../core/smooth';
import { $, $$, isNarrow, reducedMotion, idle, clamp } from '../core/env';
import { drawPoster, heroLayout, heroPoster, introEnds, type HeroLayout } from './poster';
import { t } from '../i18n/i18n';

export type { HeroLayout } from './poster';

const PHASES = () => [t('КМД'), t('Сборка'), t('Цинкование'), t('Линия')];
/** progress boundaries of the four phases */
export const PHASE_AT = [0, 0.2, 0.55, 0.78, 1];

export function initHero() {
  const hero = $('[data-hero]');
  const stage = $('.hero__stage', hero!) as HTMLElement;
  const svg = $<SVGSVGElement>('[data-hero-poster]')!;
  const canvas = $<HTMLCanvasElement>('[data-hero-gl]')!;
  const phases = $$('.phase', hero!);
  const stageLabel = $('[data-stamp-stage]')!;
  const sheetLabel = $('[data-stamp-sheet]')!;
  const bar = $('[data-stamp-bar]')!;
  const copy = $('.hero__copy', hero!)!;
  if (!hero) return;

  // the drawing is already on the page and drawing itself (./poster, in the entry chunk);
  // the title lines rise by CSS from the first paint (main.css, "Hero intro")
  let layout = heroPoster?.layout ?? heroLayout(stage);
  let poster = heroPoster?.poster ?? drawPoster(svg, layout);
  let progress = 0;
  let scene: { setProgress(p: number): void; resize(L: HeroLayout): void } | null = null;
  // The scene is built ahead of the first scroll, but at the very top it has nothing to show yet
  // (its blueprint lines draw with the scroll): the finished SVG drawing stays there, and the 3D
  // takes over as soon as the visitor starts scrolling — and gives the drawing back at the top.
  let glReady = false;
  const syncGl = () => hero.classList.toggle('is-gl', glReady && (reducedMotion || progress > 0.01));

  const setPhase = (p: number) => {
    let i = 0;
    while (i < 3 && p >= PHASE_AT[i + 1]) i++;
    phases.forEach((ph, k) => ph.classList.toggle('is-active', k === i));
    stageLabel.textContent = PHASES()[i];
    sheetLabel.textContent = String(i + 1);
    bar.style.transform = `scaleX(${p})`;
    // dims belong to the drawing phase; they fade as the tower is assembled
    (poster.dims as SVGGElement).style.opacity = String(1 - clamp((p - 0.12) / 0.15));
    hero.classList.toggle('is-scrolled', p > 0.01);
    if (isNarrow()) gsap.set(copy, { opacity: 1 - clamp((p - 0.12) / 0.12), y: -clamp((p - 0.12) / 0.12) * 30 });
  };

  if (!reducedMotion) {
    ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: 'bottom bottom',
      scrub: true,
      onUpdate: self => {
        progress = self.progress;
        setPhase(progress);
        syncGl();
        scene?.setProgress(progress);
      },
    });
  } else {
    setPhase(0);
  }

  // WebGL is an enhancement: load after first paint, skip when unsupported
  const gl = (() => {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  })();
  if (gl) {
    // Phase 1 *is* the drawing, so the SVG carries the first screen on its own. The 3D scene
    // assembles the tower as the visitor scrolls, so it has to be there before the first scroll:
    // three.js starts downloading at once, and the scene (shader compile + environment map) is
    // built as soon as the page-load drawing is over — or at the first sign of intent, if that
    // comes sooner. Waiting for the intent itself left the tower unassembled for seconds.
    const chunk = import('./scene');
    let started = false;
    const start = async () => {
      if (started) return;
      started = true;
      intents.forEach(ev => window.removeEventListener(ev, start));
      const { createTowerScene } = await chunk;
      scene = createTowerScene(canvas, layout, () => {
        glReady = true;
        syncGl();
      }, reducedMotion);
      scene.setProgress(reducedMotion ? 1 : progress);
    };
    const intents = ['scroll', 'wheel', 'pointermove', 'touchstart', 'keydown'];
    intents.forEach(ev => window.addEventListener(ev, start, { passive: true, once: true }));
    chunk.then(
      () => setTimeout(() => idle(start, 600), Math.max(0, introEnds - performance.now())),
      () => (started = true), // no 3D then: the drawing stays
    );
  }

  let rt = 0;
  const onResize = () => {
    cancelAnimationFrame(rt);
    rt = requestAnimationFrame(() => {
      const next = heroLayout(stage);
      if (Math.abs(next.w - layout.w) < 2 && Math.abs(next.h - layout.h) < 120) return; // ignore mobile URL-bar jitter
      layout = next;
      poster = drawPoster(svg, layout);
      setPhase(progress);
      scene?.resize(layout);
    });
  };
  window.addEventListener('resize', onResize);
}
