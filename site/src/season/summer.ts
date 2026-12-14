/**
 * Summer at the foot of the page: the letters of the big "Энергоконструкция" are filled with sea,
 * and fish swim in it and scatter from the pointer. Below the name is a beach with a sand castle,
 * and crabs that run away from the pointer; a crab can be caught with a click (or a touch), carried
 * around wriggling, and let go: it drops onto the sand and runs off.
 * Pictures: public/season/summer (3D renders made for the site). With reduced motion the scene
 * stays still: the sea, the fish and the crabs where they are.
 */
import './poster.css';
import './summer.css';
import { reducedMotion } from '../core/env';
import { fitWordmark } from '../ui/wordmark';

const BASE = `${import.meta.env.BASE_URL}season/summer/`;

/* each sea creature: how big against the letters, how fast, and how it moves */
const CREATURES = [
  { name: 'clownfish', size: 0.2, speed: 70, kind: 'fish' },
  { name: 'tang', size: 0.22, speed: 85, kind: 'fish' },
  { name: 'puffer', size: 0.2, speed: 45, kind: 'fish' },
  { name: 'angelfish', size: 0.24, speed: 55, kind: 'fish' },
  { name: 'shark', size: 0.3, speed: 95, kind: 'fish' },
  { name: 'jellyfish', size: 0.24, speed: 18, kind: 'drift' },
  { name: 'turtle', size: 0.3, speed: 40, kind: 'fish' },
  { name: 'seahorse', size: 0.22, speed: 16, kind: 'drift' },
] as const;
const CRABS = ['crab-calm', 'crab-run', 'crab-scared'] as const;

interface Swimmer { type: number; x: number; y: number; vx: number; vy: number; face: number; phase: number; size: number; goal: number }
interface Bubble { x: number; y: number; r: number; vy: number; life: number }
interface Crab { x: number; y: number; vx: number; vy: number; face: number; state: 'idle' | 'run' | 'held' | 'fall'; until: number; phase: number; size: number }

const load = (name: string) => {
  const im = new Image();
  im.decoding = 'async';
  im.src = `${BASE}${name}.webp`;
  return im;
};
const ready = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0;

export function mount(footer: HTMLElement) {
  if (footer.querySelector('.smr-scene')) return;
  const word = footer.querySelector<HTMLElement>('.ftr__word');
  if (!word) return;
  footer.classList.add('ftr--poster', 'ftr--summer');

  const scene = document.createElement('div');
  scene.className = 'smr-scene';
  scene.setAttribute('aria-hidden', 'true');
  scene.innerHTML = `<svg class="smr-clip" width="0" height="0"><defs><clipPath id="smr-letters" clipPathUnits="userSpaceOnUse"><text></text></clipPath></defs></svg>
    <canvas class="smr-sea"></canvas><canvas class="smr-beach"></canvas>`;
  footer.append(scene);
  const seaCanvas = scene.querySelector<HTMLCanvasElement>('.smr-sea')!;
  const beachCanvas = scene.querySelector<HTMLCanvasElement>('.smr-beach')!;
  const sea = seaCanvas.getContext('2d')!;
  const clipText = scene.querySelector<SVGTextElement>('.smr-clip text')!;
  const beach = beachCanvas.getContext('2d')!;
  const fishImg = CREATURES.map(c => load(c.name));
  const crabImg = CRABS.map(load);
  const castleImg = load('castle');

  /* ── geometry ── */
  let W = 0, H = 0, dpr = 1, sandTop = 0, ground = 0, castle = { x: 0, y: 0, w: 0, h: 0 };
  let box = { x: 0, y: 0, w: 0, h: 0, top: 0, base: 0 }; // the name, and the top and baseline of its letters

  const layout = () => {
    W = footer.clientWidth;
    const narrow = W < 700;
    // the castle stands at the left; the name starts after it
    const cw = Math.max(110, Math.min(300, W * (narrow ? 0.26 : 0.15)));
    word.style.marginLeft = `${Math.round(cw * 0.82)}px`;
    fitWordmark(word, 2.5);
    const f = footer.getBoundingClientRect(), r = word.getBoundingClientRect();
    H = f.height;
    box = { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height, top: 0, base: 0 };
    const sandH = Math.max(22, Math.min(60, box.h * 0.16));
    sandTop = H - sandH;
    ground = H - sandH * 0.35;
    castle = { w: cw, h: (cw * 519) / 540, x: Math.max(4, box.x - cw * 0.95), y: 0 };
    castle.y = ground + 4 - castle.h;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [seaCanvas, beachCanvas]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    buildLetters();
    // the creatures and crabs are made once; on a resize they are kept inside the new name
    if (!fish.length) spawn();
    for (const s of fish) { s.x = Math.min(Math.max(s.x, box.x), box.x + box.w); s.y = clampY(s.y, s.size); }
    for (const c of crabs) { c.size = crabSize(); c.y = ground; c.x = Math.min(Math.max(c.x, castle.x + castle.w), W - c.size); }
    if (reducedMotion) draw(performance.now(), 0);
  };

  /**
   * The sea is cut to the letters by an SVG clip path with the same text, set in the same font by
   * the browser itself, so the water fills exactly the letters on screen. Canvas text would not
   * do: it cannot use the font's variation settings, and the letters would drift apart.
   */
  const buildLetters = () => {
    const cs = getComputedStyle(word);
    const size = parseFloat(cs.fontSize);
    const stretch = Number(word.dataset.stretch) || 1;
    const lineH = parseFloat(cs.lineHeight) || size;
    const text = (word.textContent ?? '').trim();
    const shown = cs.textTransform === 'uppercase' ? text.toUpperCase() : text;
    // where the baseline sits in the line box, and how high the capitals reach
    const c = document.createElement('canvas').getContext('2d');
    if (!c) return;
    c.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    const m = c.measureText(shown);
    const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
    const base = (lineH - (asc + desc)) / 2 + asc;
    box.top = box.y + (base - m.actualBoundingBoxAscent) * stretch;
    box.base = box.y + base * stretch;
    clipText.textContent = shown;
    clipText.setAttribute('x', '0');
    clipText.setAttribute('y', String(base));
    clipText.setAttribute('transform', `translate(${box.x} ${box.y}) scale(1 ${stretch})`);
    Object.assign(clipText.style, { fontFamily: cs.fontFamily, fontSize: `${size}px`, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing, fontVariationSettings: cs.fontVariationSettings });
  };

  /* ── the sea ── */
  const fish: Swimmer[] = [];
  const bubbles: Bubble[] = [];
  const letterH = () => Math.max(40, box.base - box.top);
  const clampY = (y: number, size: number) => Math.min(Math.max(y, box.top + letterH() * 0.12 + size * 0.3), box.base - size * 0.4);
  const spawn = () => {
    // every kind at least once, the quick small fish twice
    // a full sea on a wide screen, fewer on a phone; the small quick fish more often than the turtle and the shark
    const count = W < 700 ? 16 : 32;
    const order = [0, 1, 2, 3, 4, 5, 6, 7];
    const common = [0, 1, 3, 2, 0, 1, 7, 5, 3, 0, 1, 4, 2, 6];
    for (let k = 0; order.length < count; k++) order.push(common[k % common.length]);
    for (const type of order) {
      const c = CREATURES[type];
      const size = letterH() * c.size * (1.15 + Math.random() * 0.35);
      const face = Math.random() < 0.5 ? -1 : 1;
      fish.push({ type, size, face, x: box.x + Math.random() * box.w, y: 0, vx: face * c.speed, vy: 0, phase: Math.random() * 10, goal: 0 });
      const s = fish[fish.length - 1];
      s.y = clampY(box.top + Math.random() * letterH(), size);
      s.goal = s.y;
    }
  };

  /* ── the beach ── */
  const crabs: Crab[] = [];
  const crabSize = () => Math.max(52, Math.min(124, letterH() * 0.34));
  for (let i = 0; i < 3; i++) crabs.push({ x: 0, y: 0, vx: 0, vy: 0, face: 1, state: 'idle', until: 0, phase: Math.random() * 10, size: 60 });

  /* ── pointer ── */
  let px = -1e4, py = -1e4, held: Crab | null = null;
  const crabAt = (x: number, y: number) => crabs.find(c => Math.abs(x - c.x) < c.size * 0.55 && y > c.y - c.size * 0.85 && y < c.y + c.size * 0.1);

  const draw = (now: number, dt: number) => {
    const t = now / 1000;
    /* sea: water, light, fish and bubbles, then cut to the letters */
    sea.setTransform(dpr, 0, 0, dpr, 0, 0);
    sea.clearRect(0, 0, W, H);
    const lh = letterH();
    const surface = box.top + lh * 0.04; // the water stands up to the brim of the letters
    const g = sea.createLinearGradient(0, surface, 0, box.base);
    g.addColorStop(0, '#5fd3e6'); g.addColorStop(0.45, '#1f9fc8'); g.addColorStop(1, '#0b4f86');
    sea.fillStyle = g;
    sea.beginPath();
    sea.moveTo(box.x - 10, box.y + box.h);
    for (let x = box.x - 10; x <= box.x + box.w + 10; x += 16) sea.lineTo(x, surface + Math.sin(x * 0.012 + t * 1.6) * lh * 0.025 + Math.sin(x * 0.031 - t * 2.3) * lh * 0.012);
    sea.lineTo(box.x + box.w + 10, box.y + box.h);
    sea.closePath();
    sea.fill();
    // rays of sunlight in the water
    sea.save();
    sea.globalAlpha = 0.13;
    sea.fillStyle = '#ffffff';
    for (let k = 0; k < 7; k++) {
      const x = box.x + ((k / 7) * box.w + t * 30 * (k % 2 ? 1 : -0.6) + k * 97) % box.w;
      sea.beginPath();
      sea.moveTo(x, surface); sea.lineTo(x + lh * 0.12, surface);
      sea.lineTo(x - lh * 0.25, box.base); sea.lineTo(x - lh * 0.45, box.base);
      sea.fill();
    }
    sea.restore();
    // the creatures
    for (const s of fish) {
      const c = CREATURES[s.type];
      if (dt) swim(s, c, dt, t);
      const im = fishImg[s.type];
      if (!ready(im)) continue;
      const w = (s.size * im.naturalWidth) / Math.max(im.naturalWidth, im.naturalHeight);
      const h = (s.size * im.naturalHeight) / Math.max(im.naturalWidth, im.naturalHeight);
      sea.save();
      sea.translate(s.x, s.y);
      if (c.kind === 'fish') {
        sea.scale(s.face, 1);
        sea.rotate(Math.max(-0.4, Math.min(0.4, (s.vy / (Math.abs(s.vx) + 30)) * s.face)));
        sea.scale(1 + Math.sin(t * 9 + s.phase) * 0.03, 1); // the tail beats
      } else {
        sea.scale(1, 1 + Math.sin(t * 2.4 + s.phase) * 0.06); // the jellyfish pulses, the seahorse bobs
      }
      sea.drawImage(im, -w / 2, -h / 2, w, h);
      sea.restore();
    }
    sea.fillStyle = 'rgba(255,255,255,0.7)';
    sea.strokeStyle = 'rgba(255,255,255,0.8)';
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.life += dt;
      b.y -= b.vy * dt;
      b.x += Math.sin(b.life * 5 + b.r) * 12 * dt;
      if (b.y < surface || b.life > 4) { bubbles.splice(i, 1); continue; }
      sea.beginPath(); sea.arc(b.x, b.y, b.r, 0, Math.PI * 2); sea.globalAlpha = 0.55; sea.stroke(); sea.globalAlpha = 1;
    }
    if (dt && Math.random() < dt * 3) bubbles.push({ x: box.x + Math.random() * box.w, y: box.base - 4, r: 1.5 + Math.random() * 3, vy: 30 + Math.random() * 30, life: 0 });
    /* beach: sand, the castle, the crabs */
    beach.setTransform(dpr, 0, 0, dpr, 0, 0);
    beach.clearRect(0, 0, W, H);
    const sg = beach.createLinearGradient(0, sandTop, 0, H);
    sg.addColorStop(0, '#f3d79a'); sg.addColorStop(1, '#d9ae62');
    beach.fillStyle = sg;
    beach.beginPath();
    beach.moveTo(0, H);
    for (let x = 0; x <= W + 20; x += 20) beach.lineTo(x, sandTop + Math.sin(x * 0.015) * 4 + Math.sin(x * 0.047) * 2);
    beach.lineTo(W, H);
    beach.closePath();
    beach.fill();
    // a little foam where the sand meets the light
    beach.strokeStyle = 'rgba(255,255,255,0.35)';
    beach.lineWidth = 1.5;
    beach.stroke();
    drawCastle(t, dt);
    for (const c of crabs) {
      if (dt) walk(c, dt, now);
      const frame = c.state === 'held' || c.state === 'fall' ? 2 : c.state === 'run' ? (Math.floor(t * 9 + c.phase) % 2 ? 1 : 0) : 0;
      const im = crabImg[frame];
      if (!ready(im)) continue;
      const h = c.size * (frame === 0 ? 0.74 : 0.8), w = (h * im.naturalWidth) / im.naturalHeight;
      beach.save();
      beach.translate(c.x, c.y);
      if (c.state === 'held') beach.rotate(Math.sin(t * 22 + c.phase) * 0.28); // wriggles in the hand
      else if (c.state === 'run') beach.translate(0, -Math.abs(Math.sin(t * 18 + c.phase)) * 3);
      else beach.scale(1, 1 + Math.sin(t * 2 + c.phase) * 0.02);
      beach.drawImage(im, -w / 2, -h, w, h);
      beach.restore();
    }
  };

  /* ── the sand castle: quick clicks knock it down bit by bit, then it builds itself up again ── */
  const STAGES = 6;
  let damage = 0, shown = 0, shake = 0, rebuildAt = 0;
  const grains: { x: number; y: number; vx: number; vy: number; r: number; life: number }[] = [];
  const chunks: { x: number; y: number; vx: number; vy: number; rot: number; spin: number; sx: number; sy: number; s: number; life: number }[] = [];
  /** How much of the castle is gone, from the top: 0 whole, 1 a heap of sand. */
  const gone = () => Math.min(1, shown / STAGES);
  const hitCastle = (x: number, y: number) => x > castle.x + castle.w * 0.08 && x < castle.x + castle.w * 0.92 && y > castle.y + castle.h * gone() * 0.85 && y < ground + 6;
  const knock = (x: number, y: number, now: number) => {
    const before = Math.floor(damage);
    damage = Math.min(STAGES, damage + 0.55);
    shake = 1;
    rebuildAt = now + 7000;
    for (let k = 0; k < 14; k++) grains.push({ x, y, vx: (Math.random() - 0.5) * 260, vy: -80 - Math.random() * 200, r: 1.2 + Math.random() * 2.4, life: 0 });
    // a whole step knocked off: pieces of the castle tumble down
    if (Math.floor(damage) > before) {
      const top = castle.y + castle.h * (before / STAGES) * 0.85, band = castle.h * 0.85 / STAGES;
      for (let k = 0; k < 9; k++) {
        const fx = castle.x + castle.w * (0.12 + Math.random() * 0.76), fy = top + Math.random() * band;
        chunks.push({ x: fx, y: fy, vx: (fx - (castle.x + castle.w / 2)) * 1.6 + (Math.random() - 0.5) * 80, vy: -60 - Math.random() * 120, rot: 0, spin: (Math.random() - 0.5) * 8,
          sx: ((fx - castle.x) / castle.w) * 540, sy: ((fy - castle.y) / castle.h) * 519, s: castle.w * (0.1 + Math.random() * 0.08), life: 0 });
      }
    }
  };
  const drawCastle = (t: number, dt: number) => {
    const now = t * 1000;
    // a half-knocked step comes back if the clicks stop; a whole step stays until the castle rebuilds
    if (dt) {
      const floor = Math.floor(damage);
      if (damage > floor) damage = Math.max(floor, damage - dt * 0.35);
      if (rebuildAt && now > rebuildAt) { damage = Math.max(0, damage - dt * 1.4); if (!damage) rebuildAt = 0; }
      shown += (damage - shown) * Math.min(1, dt * (rebuildAt && now > rebuildAt ? 3 : 8));
      shake = Math.max(0, shake - dt * 4);
    }
    const g = gone();
    // the heap of fallen sand at the foot grows as the castle comes down
    if (g > 0.01) {
      beach.fillStyle = '#e3bd74';
      beach.beginPath();
      beach.ellipse(castle.x + castle.w / 2, ground + 4, castle.w * (0.42 + g * 0.18), castle.h * 0.16 * g, 0, Math.PI, 0);
      beach.fill();
    }
    if (ready(castleImg)) {
      beach.save();
      beach.translate(Math.sin(t * 60) * shake * 3, 0);
      if (g > 0.001) {
        // what is left: everything under a ragged line that moves down as the castle breaks
        const line = castle.y + castle.h * g * 0.85;
        beach.beginPath();
        beach.moveTo(castle.x - 10, ground + 10);
        for (let k = 0; k <= 12; k++) {
          const x = castle.x + (castle.w * k) / 12;
          beach.lineTo(x, line + Math.sin(k * 2.7 + Math.floor(shown) * 1.3) * castle.h * 0.05 * Math.min(1, g * 4));
        }
        beach.lineTo(castle.x + castle.w + 10, ground + 10);
        beach.closePath();
        beach.clip();
      }
      beach.drawImage(castleImg, castle.x, castle.y, castle.w, castle.h);
      beach.restore();
    }
    // pieces of castle tumbling down, sand flying
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i];
      c.life += dt;
      if (c.life > 2.4) { chunks.splice(i, 1); continue; }
      if (c.y < ground) { c.vy += 1400 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.spin * dt; } else { c.y = ground; c.vx = 0; c.spin = 0; }
      if (!ready(castleImg)) continue;
      beach.save();
      beach.globalAlpha = Math.min(1, (2.4 - c.life) / 0.8);
      beach.translate(c.x, c.y - c.s / 2);
      beach.rotate(c.rot);
      const src = 540 * (c.s / castle.w);
      beach.drawImage(castleImg, c.sx - src / 2, c.sy - src / 2, src, src, -c.s / 2, -c.s / 2, c.s, c.s);
      beach.restore();
    }
    beach.fillStyle = '#f0cf8a';
    for (let i = grains.length - 1; i >= 0; i--) {
      const p = grains[i];
      p.life += dt;
      p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.y > ground + 4 || p.life > 2) { grains.splice(i, 1); continue; }
      beach.beginPath(); beach.arc(p.x, p.y, p.r, 0, Math.PI * 2); beach.fill();
    }
  };

  /** A fish swims along, turns at the edges of the name, and darts away from the pointer. */
  const swim = (s: Swimmer, c: (typeof CREATURES)[number], dt: number, t: number) => {
    const dx = s.x - px, dy = s.y - py, d = Math.hypot(dx, dy);
    const scare = Math.max(110, letterH() * 0.5);
    if (d < scare) {
      const k = (1 - d / scare) * 900 * dt;
      s.vx += (dx / (d || 1)) * k;
      s.vy += (dy / (d || 1)) * k;
      if (Math.random() < dt * 6) bubbles.push({ x: s.x, y: s.y, r: 1.5 + Math.random() * 2, vy: 40, life: 0 });
    }
    // back to the creature's own pace and depth
    const want = c.kind === 'drift' ? Math.sin(t * 0.3 + s.phase) * c.speed : (s.vx >= 0 ? 1 : -1) * c.speed;
    s.vx += (want - s.vx) * Math.min(1, dt * 1.2);
    if (Math.random() < dt * 0.2) s.goal = clampY(box.top + Math.random() * letterH(), s.size);
    s.vy += ((s.goal - s.y) * 0.8 - s.vy) * Math.min(1, dt * 1.5);
    if (c.kind === 'drift') s.vy += Math.sin(t * 1.2 + s.phase) * 6 * dt;
    s.x += s.vx * dt; s.y += s.vy * dt;
    s.y = clampY(s.y, s.size);
    const l = box.x + s.size * 0.3, r = box.x + box.w - s.size * 0.3;
    if (s.x < l) { s.x = l; s.vx = Math.abs(s.vx); }
    if (s.x > r) { s.x = r; s.vx = -Math.abs(s.vx); }
    if (c.kind === 'fish' && Math.abs(s.vx) > 5) s.face = s.vx > 0 ? 1 : -1;
  };

  /** A crab sits, scuttles about, runs away from the pointer, and falls when let go. */
  const walk = (c: Crab, dt: number, now: number) => {
    const left = castle.x + castle.w * 0.9 + c.size * 0.5, right = W - c.size * 0.6;
    if (c.state === 'held') return;
    if (c.state === 'fall') {
      c.vy += 1800 * dt; c.y += c.vy * dt; c.x += c.vx * dt;
      if (c.y >= ground) {
        c.y = ground;
        if (Math.abs(c.vy) > 220) { c.vy = -c.vy * 0.3; return; } // a little bounce
        c.state = 'run'; c.vy = 0; c.until = now + 1200;
        c.vx = (Math.random() < 0.5 ? -1 : 1) * 260;
      }
      return;
    }
    const d = c.x - px, near = Math.abs(d) < c.size * 2.2 && py > ground - c.size * 3;
    if (near) { c.state = 'run'; c.until = now + 700; c.vx = (d >= 0 ? 1 : -1) * 300; } // runs away sideways
    else if (c.state === 'idle' && now > c.until) {
      c.state = 'run'; c.until = now + 500 + Math.random() * 900;
      c.vx = (Math.random() < 0.5 ? -1 : 1) * (60 + Math.random() * 60);
    } else if (c.state === 'run' && now > c.until) {
      c.state = 'idle'; c.until = now + 1500 + Math.random() * 3500; c.vx = 0;
    }
    c.x += c.vx * dt;
    if (c.x < left) { c.x = left; c.vx = Math.abs(c.vx); }
    if (c.x > right) { c.x = right; c.vx = -Math.abs(c.vx); }
  };

  /* ── animation ── */
  let running = false, visible = false, last = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    draw(now, dt);
    if (visible || held) requestAnimationFrame(frame);
    else running = false;
  };
  const run = () => {
    if (running || reducedMotion) return;
    running = true; last = performance.now();
    requestAnimationFrame(frame);
  };

  const local = (e: PointerEvent) => {
    const f = footer.getBoundingClientRect();
    px = e.clientX - f.left; py = e.clientY - f.top;
  };
  footer.addEventListener('pointermove', e => {
    local(e);
    if (held) { held.x = px; held.y = py + held.size * 0.45; return; }
    footer.classList.toggle('is-over-crab', !!crabAt(px, py));
    footer.classList.toggle('is-over-castle', !crabAt(px, py) && hitCastle(px, py));
    // a stroke through the water leaves bubbles behind
    if (!reducedMotion && px > box.x && px < box.x + box.w && py > box.top && py < box.base && Math.random() < 0.5) {
      bubbles.push({ x: px + (Math.random() - 0.5) * 10, y: py, r: 1.5 + Math.random() * 3, vy: 40 + Math.random() * 40, life: 0 });
    }
  }, { passive: true });
  footer.addEventListener('pointerdown', e => {
    local(e);
    const c = !reducedMotion && crabAt(px, py);
    if (!c) {
      // (no text selection from the quick clicks)
      if (!reducedMotion && hitCastle(px, py)) { e.preventDefault(); knock(px, py, performance.now()); run(); }
      return;
    }
    e.preventDefault();
    held = c; c.state = 'held'; c.vx = 0; c.vy = 0;
    c.x = px; c.y = py + c.size * 0.45;
    footer.setPointerCapture(e.pointerId);
    footer.classList.add('is-holding');
    run();
  });
  const drop = () => {
    if (!held) return;
    held.state = 'fall'; held.vy = 0; held.vx = (Math.random() - 0.5) * 80;
    held = null;
    footer.classList.remove('is-holding');
  };
  footer.addEventListener('pointerup', drop);
  footer.addEventListener('pointercancel', drop);
  footer.addEventListener('pointerleave', () => { if (!held) { px = py = -1e4; } });
  // a finger on a crab picks it up instead of scrolling the page
  footer.addEventListener('touchstart', e => {
    const f = footer.getBoundingClientRect(), p = e.touches[0];
    if (p && crabAt(p.clientX - f.left, p.clientY - f.top)) e.preventDefault();
  }, { passive: false });

  /* ── life cycle ── */
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) run();
  }).observe(footer);
  let lastW = 0;
  new ResizeObserver(() => {
    if (footer.clientWidth === lastW) return;
    lastW = footer.clientWidth;
    layout();
  }).observe(footer);
  document.fonts?.ready.then(() => layout());
  [...fishImg, ...crabImg, castleImg].forEach(im => im.addEventListener('load', () => reducedMotion && draw(performance.now(), 0)));
  layout();
  // the crabs start spread over the beach
  crabs.forEach((c, i) => { c.x = castle.x + castle.w + (W - castle.x - castle.w) * (0.2 + i * 0.3); c.y = ground; c.size = crabSize(); c.until = performance.now() + i * 900; });
  if (reducedMotion) draw(performance.now(), 0);
}
