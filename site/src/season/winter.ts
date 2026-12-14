/**
 * Winter at the foot of the page: snowmen and fir trees stand at the edges of the big
 * "Энергоконструкция", a garland hangs on the letters, and snow falls from the letters where the
 * pointer passes. The snowmen watch the pointer, lean away when it comes close and hop when
 * clicked; the trees shake snow off when touched and light up when clicked.
 * Pictures: public/season/winter (3D renders made for the site). With reduced motion the scene
 * stays still: no snow, no following eyes.
 */
import './poster.css';
import './winter.css';
import { reducedMotion } from '../core/env';
import { fitWordmark } from '../ui/wordmark';

const BASE = `${import.meta.env.BASE_URL}season/winter/`;

/* where the eyes go on snowman.webp, in fractions of the picture */
const EYES = { y: 0.326, left: 0.384, right: 0.622, size: 0.05 };

interface Flake { x: number; y: number; vx: number; vy: number; r: number; spin: number; a: number; life: number; landed: number; stuck: boolean; inside: boolean }

export function mount(footer: HTMLElement) {
  if (footer.querySelector('.wtr-scene')) return;
  const word = footer.querySelector<HTMLElement>('.ftr__word');
  if (!word) return;
  footer.classList.add('ftr--poster', 'ftr--winter');
  fitWordmark(word);

  const scene = document.createElement('div');
  scene.className = 'wtr-scene';
  scene.setAttribute('aria-hidden', 'true');
  scene.innerHTML = `
    <canvas class="wtr-snow"></canvas>
    <svg class="wtr-garland"></svg>
    <svg class="wtr-ground" preserveAspectRatio="none"></svg>
    <div class="wtr-side wtr-side--l">
      ${tree('wtr-tree--big')}
      ${snowman('wtr-man--small wtr-man--flip')}
    </div>
    <div class="wtr-side wtr-side--r">
      ${snowman('wtr-man--big')}
      ${tree('wtr-tree--small')}
    </div>`;
  footer.append(scene);

  const canvas = scene.querySelector<HTMLCanvasElement>('.wtr-snow')!;
  const ctx = canvas.getContext('2d')!;
  const garland = scene.querySelector<SVGSVGElement>('.wtr-garland')!;
  const drift = scene.querySelector<SVGSVGElement>('.wtr-ground')!;
  const men = [...scene.querySelectorAll<HTMLElement>('.wtr-man')];
  const trees = [...scene.querySelectorAll<HTMLElement>('.wtr-tree')];

  /* ── geometry: the footer box, the word box, and which pixels are letters ── */
  let W = 0, H = 0, dpr = 1, ground = 0;
  let wordBox = { x: 0, y: 0, w: 0, h: 0 };
  let mask: Uint8ClampedArray | null = null;
  let maskW = 0;
  const MASK_SCALE = 0.25; // a quarter of the resolution is plenty to know where a letter is

  const layout = () => {
    const f = footer.getBoundingClientRect();
    W = f.width; H = f.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const r = word.getBoundingClientRect();
    wordBox = { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height };
    ground = H - Math.max(10, H * 0.02);
    measureLines();
    buildMask();
    drawGarland();
    drawDrift();
  };

  /** The letters drawn once off screen: snow sticks where a flake falls onto a letter. */
  /** The lines of the name as drawn: text, left edge, baseline and width, in footer pixels. */
  let lines: { text: string; x: number; base: number; top: number; w: number }[] = [];
  let stretch = 1, lineH = 0, firstBase = 0; // the name may be stretched upward (src/ui/wordmark.ts)
  const measureLines = () => {
    const cs = getComputedStyle(word);
    const size = parseFloat(cs.fontSize);
    lineH = parseFloat(cs.lineHeight) || size;
    stretch = Number(word.dataset.stretch) || 1;
    const c = document.createElement('canvas').getContext('2d');
    if (!c) return;
    c.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing;
    const upper = cs.textTransform === 'uppercase';
    const texts = word.innerHTML.split(/<br\s*\/?>/i).map(t => t.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim()).map(t => (upper ? t.toUpperCase() : t));
    lines = texts.map((text, i) => {
      const m = c.measureText(text);
      // the glyphs sit centred in a line box of line-height; the stretch grows everything downward from the top
      const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
      const off = i * lineH + (lineH - (asc + desc)) / 2 + asc;
      if (!i) firstBase = off;
      return { text, x: wordBox.x, base: wordBox.y + off * stretch, top: wordBox.y + (off - m.actualBoundingBoxAscent) * stretch, w: m.width };
    });
  };

  /** The letters drawn once off screen: snow sticks where a flake falls onto a letter. */
  const buildMask = () => {
    const cs = getComputedStyle(word);
    maskW = Math.ceil(W * MASK_SCALE);
    const mh = Math.ceil(H * MASK_SCALE);
    if (!maskW || !mh) return;
    const off = document.createElement('canvas');
    off.width = maskW; off.height = mh;
    const c = off.getContext('2d');
    if (!c) return;
    c.font = `${cs.fontWeight} ${parseFloat(cs.fontSize)}px ${cs.fontFamily}`;
    (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = cs.letterSpacing;
    c.textBaseline = 'alphabetic';
    // drawn at full size from the top of the name, then scaled down and stretched like the real one
    c.setTransform(MASK_SCALE, 0, 0, MASK_SCALE * stretch, wordBox.x * MASK_SCALE, wordBox.y * MASK_SCALE);
    lines.forEach((l, i) => c.fillText(l.text, 0, firstBase + i * lineH));
    mask = c.getImageData(0, 0, maskW, mh).data;
  };
  const isLetter = (x: number, y: number) => {
    if (!mask) return false;
    const i = (Math.floor(y * MASK_SCALE) * maskW + Math.floor(x * MASK_SCALE)) * 4 + 3;
    return (mask[i] ?? 0) > 100;
  };

  /* ── the garland: wires sag between pins along the top of the letters ── */
  const drawGarland = () => {
    garland.setAttribute('viewBox', `0 0 ${W} ${H}`);
    let wires = '', bulbs = '';
    let n = 0;
    for (const l of lines) {
      const left = l.x + l.w * 0.01, right = Math.min(W, l.x + l.w) - l.w * 0.01;
      const top = l.top + (l.base - l.top) * 0.06;
      const spans = Math.max(2, Math.round((right - left) / (W < 700 ? 160 : 230)));
      const step = (right - left) / spans;
      const sag = (l.base - l.top) * 0.09;
      const r = Math.max(3, Math.min(6, (l.base - l.top) / 40)); // bulbs grow with the letters
      for (let s = 0; s < spans; s++) {
        const x0 = left + s * step, x1 = x0 + step;
        wires += `<path d="M${x0.toFixed(1)} ${top.toFixed(1)} Q${(x0 + step / 2).toFixed(1)} ${(top + sag * 2).toFixed(1)} ${x1.toFixed(1)} ${top.toFixed(1)}"/>`;
        const per = Math.max(4, Math.round(step / (r * 11)));
        for (let k = 1; k < per; k++) {
          const t = k / per;
          const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * (x0 + step / 2) + t * t * x1;
          const y = (1 - t) ** 2 * top + 2 * (1 - t) * t * (top + sag * 2) + t * t * top;
          const hue = n % 3 === 0 ? 'w' : 'y';
          bulbs += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><g class="wtr-bulb wtr-bulb--${hue}" style="--d:${((n * 0.37) % 3).toFixed(2)}s;--i:${n}"><circle class="wtr-bulb__glow" r="${(r * 2.6).toFixed(1)}"/><circle r="${r.toFixed(1)}"/></g></g>`;
          n++;
        }
      }
    }
    garland.innerHTML = `<g class="wtr-wire">${wires}</g>${bulbs}`;
  };

  /** A soft snow drift along the bottom: gentle uneven waves, brighter on top. */
  const drawDrift = () => {
    const w = Math.max(1, Math.round(W)), h = 40;
    drift.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let d = `M0 ${h} L0 ${h * 0.55}`;
    for (let x = 0; x < w; x += 140) {
      const peak = h * (0.15 + 0.3 * Math.abs(Math.sin(x * 0.013)));
      d += ` Q${x + 70} ${peak.toFixed(1)} ${x + 140} ${(h * (0.45 + 0.15 * Math.sin(x * 0.021))).toFixed(1)}`;
    }
    d += ` L${w} ${h} Z`;
    drift.innerHTML = `<defs><linearGradient id="wtr-drift" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cfd6da"/></linearGradient></defs><path d="${d}"/>`;
  };

  /* ── snow ── */
  const flakes: Flake[] = [];
  const MAX = 420;
  const add = (x: number, y: number, o: Partial<Flake> = {}) => {
    if (flakes.length >= MAX) flakes.shift();
    flakes.push({ x, y, vx: (Math.random() - 0.5) * 18, vy: 18 + Math.random() * 30, r: 1.2 + Math.random() * 2.8, spin: Math.random() * 6, a: 0.55 + Math.random() * 0.45, life: 0, landed: 0, stuck: false, inside: isLetter(x, y), ...o });
  };

  const drawFlake = (f: Flake) => {
    ctx.globalAlpha = f.a * (f.landed ? Math.max(0, 1 - f.landed / 3.2) : 1);
    if (f.r < 2.6) {
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      return;
    }
    // a bigger flake is a little six-armed star
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.spin);
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * f.r * 1.5, Math.sin(a) * f.r * 1.5);
    }
    ctx.stroke(); ctx.restore();
  };

  let running = false, visible = false, last = 0, ambient = 0;
  const frame = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    // a few flakes fall on their own: the scene is never quite still
    ambient += dt;
    if (ambient > 0.5) { ambient = 0; add(Math.random() * W, -6, { a: 0.35 + Math.random() * 0.3 }); }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 0.9; ctx.lineCap = 'round';
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i];
      f.life += dt;
      if (f.landed) {
        f.landed += dt;
        if (f.landed > 3.2) { flakes.splice(i, 1); continue; }
      } else {
        f.spin += dt * 0.8;
        f.vx += Math.sin(f.life * 1.6 + f.r) * 6 * dt; // the drift of a falling flake
        f.x += f.vx * dt; f.y += f.vy * dt;
        const inLetter = isLetter(f.x, f.y);
        if (inLetter && !f.inside && Math.random() < 0.55) { f.landed = 0.01; f.stuck = true; } // settles on top of a letter
        f.inside = inLetter;
        if (f.y >= ground - f.r) { f.y = ground - f.r; f.landed = 0.01; }
        if (f.x < -20 || f.x > W + 20) { flakes.splice(i, 1); continue; }
      }
      drawFlake(f);
    }
    ctx.globalAlpha = 1;
    if (visible) requestAnimationFrame(frame);
    else running = false;
  };
  const run = () => {
    if (running || reducedMotion) return;
    running = true; last = performance.now();
    requestAnimationFrame(frame);
  };

  /* ── the pointer: snow from the letters, eyes that follow ── */
  let px = -1e4, py = -1e4, lastSpawn = { x: 0, y: 0 };
  const onMove = (e: PointerEvent) => {
    const f = footer.getBoundingClientRect();
    px = e.clientX - f.left; py = e.clientY - f.top;
    const inWord = px > wordBox.x && px < wordBox.x + wordBox.w && py > wordBox.y && py < wordBox.y + wordBox.h;
    if (inWord && !reducedMotion) {
      // the faster the pointer moves, the more it snows
      const d = Math.hypot(px - lastSpawn.x, py - lastSpawn.y);
      const count = Math.min(6, Math.floor(d / 9));
      for (let k = 0; k < count; k++) add(px + (Math.random() - 0.5) * 26, py + (Math.random() - 0.5) * 16, { vy: 10 + Math.random() * 30 });
      if (count) lastSpawn = { x: px, y: py };
    }
    look(e.clientX, e.clientY);
  };

  const look = (cx: number, cy: number) => {
    if (reducedMotion) return;
    for (const m of men) {
      const r = m.getBoundingClientRect();
      const ex = r.left + r.width / 2, ey = r.top + r.height * EYES.y;
      const dx = cx - ex, dy = cy - ey, dist = Math.hypot(dx, dy) || 1;
      const reach = r.width * 0.022;
      m.style.setProperty('--ex', `${((dx / dist) * reach).toFixed(2)}px`);
      m.style.setProperty('--ey', `${((dy / dist) * reach * 0.8).toFixed(2)}px`);
      // turns a little toward the pointer, and leans away when it comes very close
      const near = dist < r.width * 0.7;
      const tilt = near ? -Math.sign(dx) * 7 : Math.max(-5, Math.min(5, dx / 90));
      m.style.setProperty('--tilt', `${tilt.toFixed(2)}deg`);
    }
  };

  /* ── clicks and touches ── */
  for (const m of men) {
    m.addEventListener('click', () => {
      m.classList.remove('is-hop'); void m.offsetWidth; m.classList.add('is-hop');
      const f = footer.getBoundingClientRect(), r = m.getBoundingClientRect();
      for (let k = 0; k < 18; k++) add(r.left - f.left + r.width * (0.25 + Math.random() * 0.5), r.top - f.top + r.height * (0.05 + Math.random() * 0.3), { vy: -40 - Math.random() * 60, vx: (Math.random() - 0.5) * 120 });
      run();
    });
    blink(m);
  }
  for (const tr of trees) {
    const shake = () => {
      if (tr.classList.contains('is-shake')) return;
      tr.classList.add('is-shake');
      setTimeout(() => tr.classList.remove('is-shake'), 900);
      const f = footer.getBoundingClientRect(), r = tr.getBoundingClientRect();
      for (let k = 0; k < 14; k++) add(r.left - f.left + r.width * (0.15 + Math.random() * 0.7), r.top - f.top + r.height * (0.2 + Math.random() * 0.6), { vy: 20 + Math.random() * 30 });
      run();
    };
    tr.addEventListener('pointerenter', shake);
    tr.addEventListener('click', () => {
      shake();
      // the tree lights up, and the garland on the letters runs a wave of light
      tr.classList.toggle('is-lit');
      garland.classList.remove('is-wave'); void garland.getBoundingClientRect(); garland.classList.add('is-wave');
    });
  }

  /* ── life cycle: nothing runs until the footer is on screen ── */
  footer.addEventListener('pointermove', onMove, { passive: true });
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) run();
  }).observe(footer);
  new ResizeObserver(() => layout()).observe(footer);
  document.fonts?.ready.then(() => { fitWordmark(word); layout(); });
  let vw = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === vw) return;
    vw = window.innerWidth;
    fitWordmark(word);
  });
  layout();
}

function snowman(cls: string) {
  return `<button type="button" class="wtr-man ${cls}" tabindex="-1" style="--top:${EYES.y * 100}%;--size:${EYES.size * 100}%">
    <img src="${BASE}snowman.webp" alt="" draggable="false" decoding="async">
    <span class="wtr-eye" style="left:${EYES.left * 100}%"></span><span class="wtr-eye" style="left:${EYES.right * 100}%"></span>
  </button>`;
}

function tree(cls: string) {
  const sparks = Array.from({ length: 12 }, (_, i) => {
    // sparks inside the cone of the tree
    const y = 18 + Math.random() * 62, half = ((y - 10) / 80) * 34;
    return `<i style="left:${(50 + (Math.random() * 2 - 1) * half).toFixed(1)}%;top:${y.toFixed(1)}%;--d:${(i * 0.29).toFixed(2)}s"></i>`;
  }).join('');
  return `<button type="button" class="wtr-tree ${cls}" tabindex="-1"><img src="${BASE}tree.webp" alt="" draggable="false" decoding="async"><span class="wtr-sparks">${sparks}</span></button>`;
}

/** The snowman blinks now and then. */
function blink(m: HTMLElement) {
  if (reducedMotion) return;
  const next = () => setTimeout(() => {
    m.classList.add('is-blink');
    setTimeout(() => m.classList.remove('is-blink'), 140);
    next();
  }, 2600 + Math.random() * 4200);
  next();
}
