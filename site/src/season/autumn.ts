/**
 * Autumn at the foot of the page: one big tree in full autumn colour stands at the right edge with
 * its branches reaching across to the left, over the big "Энергоконструкция". Where the pointer
 * passes over the crown, leaves come off and flutter down (the tree never goes bare); a click
 * shakes the tree and a whole shower falls. Fallen leaves stay on the ground and pile up. The
 * pointer moving through them kicks them the way it moves (up, and they fly); holding the button
 * and dragging rakes them into a heap; a quick swipe or a click on the heap scatters it again.
 * Pictures: public/season/autumn (3D renders made for the site). The points of the crown where
 * leaves come from are in autumn-crown.json (fractions of tree.webp, x and y in turn).
 * With reduced motion the scene stays still: the tree and a few leaves on the ground.
 */
import './poster.css';
import './autumn.css';
import { reducedMotion } from '../core/env';
import { fitWordmark } from '../ui/wordmark';
import CROWN from './autumn-crown.json';

const BASE = `${import.meta.env.BASE_URL}season/autumn/`;
const TREE = { w: 1, h: 1 }; // tree.webp, set below
const LEAVES = 8; // leaf-1.webp … leaf-8.webp
const GROUND_MAX = 110; // leaves lying on the ground at most: a new one lands, the oldest fades away
const AIR_MAX = 70; // leaves in the air at most

interface Leaf {
  x: number; y: number; vx: number; vy: number;
  rot: number; spin: number; flip: number; size: number; img: number;
  rest: boolean; born: number; fade: number;
  amb: boolean; // came down by itself: it melts away as soon as it lands
}

const load = (name: string) => {
  const im = new Image();
  im.decoding = 'async';
  im.src = `${BASE}${name}.webp`;
  return im;
};
const ready = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0;

export function mount(footer: HTMLElement) {
  if (footer.querySelector('.atm-scene')) return;
  const word = footer.querySelector<HTMLElement>('.ftr__word');
  if (!word) return;
  footer.classList.add('ftr--poster', 'ftr--autumn');

  const scene = document.createElement('div');
  scene.className = 'atm-scene';
  scene.setAttribute('aria-hidden', 'true');
  scene.innerHTML = `<img class="atm-tree" src="${BASE}tree.webp" alt="" draggable="false" decoding="async"><canvas class="atm-canvas"></canvas>`;
  footer.append(scene);
  const treeEl = scene.querySelector<HTMLImageElement>('.atm-tree')!;
  const canvas = scene.querySelector<HTMLCanvasElement>('.atm-canvas')!;
  const ctx = canvas.getContext('2d')!;
  const leafImg = Array.from({ length: LEAVES }, (_, i) => load(`leaf-${i + 1}`));

  /* ── geometry ── */
  let W = 0, H = 0, dpr = 1, ground = 0, room = 0, leafSize = 24;
  let tree = { x: 0, y: 0, w: 0, h: 0 };
  let crown: { x: number; y: number }[] = [];
  let treeMask: Uint8ClampedArray | null = null; // where the tree is, to know a click on it
  const MASK = { w: 160, h: 0 };

  const layout = () => {
    if (!TREE.h) return;
    W = footer.clientWidth;
    const narrow = W < 700;
    // as in spring: across almost the whole width, no taller than 80% of the screen
    const maxH = window.innerHeight * (narrow ? 0.6 : 0.8);
    let tw = W * (narrow ? 1.1 : 0.97), th = (tw * TREE.h) / TREE.w;
    if (th > maxH) { th = maxH; tw = Math.min(tw, ((th * TREE.w) / TREE.h) * 1.45); }
    const shift = tw * 0.05;
    word.style.marginRight = `${Math.max(0, tw * 0.13 - shift - 16)}px`;
    fitWordmark(word);
    const base = footer.offsetHeight - room;
    room = Math.max(0, Math.ceil(th + 8) - base);
    footer.style.setProperty('--atm-room', `${room}px`);
    H = base + room;
    ground = H - Math.max(8, H * 0.012);
    tree = { x: W - tw + shift, y: ground - th, w: tw, h: th };
    Object.assign(treeEl.style, { left: `${tree.x}px`, top: `${tree.y}px`, width: `${tw}px`, height: `${th}px` });
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    leafSize = Math.max(16, Math.min(34, tw * 0.019));
    crown = [];
    for (let i = 0; i < CROWN.length; i += 2) crown.push({ x: tree.x + CROWN[i] * tw, y: tree.y + CROWN[i + 1] * th });
    // leaves on the ground stay where they are; any off the new width come back in
    for (const l of leaves) { l.x = Math.min(Math.max(l.x, 4), W - 4); if (l.rest) l.y = ground; }
    if (reducedMotion) draw(performance.now(), 0);
  };

  /** A small map of the tree picture: is there tree under this point? */
  const buildMask = () => {
    MASK.h = Math.round((MASK.w * TREE.h) / TREE.w);
    const c = document.createElement('canvas');
    c.width = MASK.w; c.height = MASK.h;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (!x) return;
    x.drawImage(treeEl, 0, 0, MASK.w, MASK.h);
    treeMask = x.getImageData(0, 0, MASK.w, MASK.h).data;
  };
  const onTree = (x: number, y: number) => {
    if (!treeMask || x < tree.x || y < tree.y || x > tree.x + tree.w || y > tree.y + tree.h) return false;
    const mx = Math.floor(((x - tree.x) / tree.w) * MASK.w), my = Math.floor(((y - tree.y) / tree.h) * MASK.h);
    return (treeMask[(my * MASK.w + mx) * 4 + 3] ?? 0) > 60;
  };

  /* ── leaves ── */
  const leaves: Leaf[] = [];
  let inAir = 0; // counted every frame
  const make = (x: number, y: number, o: Partial<Leaf> = {}) => {
    if (inAir >= AIR_MAX) return;
    inAir++;
    leaves.push({ x, y, vx: (Math.random() - 0.5) * 16, vy: 4 + Math.random() * 10, rot: Math.random() * 6.3, spin: (Math.random() - 0.5) * 1.6, flip: Math.random() * 6.3,
      size: leafSize * (0.75 + Math.random() * 0.5), img: Math.floor(Math.random() * LEAVES), rest: false, born: performance.now(), fade: 0, amb: false, ...o });
  };
  /** Too many on the ground: the oldest ones fade away. */
  const trimGround = () => {
    let n = 0;
    for (const l of leaves) if (l.rest && !l.fade) n++;
    while (n > GROUND_MAX) {
      let old: Leaf | null = null;
      for (const l of leaves) if (l.rest && !l.fade && (!old || l.born < old.born)) old = l;
      if (!old) break;
      old.fade = 0.01; n--;
    }
  };
  /** Leaves come off the crown near a point (the tree itself keeps its leaves). */
  const shed = (x: number, y: number, n: number, reach: number, push = 0) => {
    const near = crown.filter(p => Math.hypot(p.x - x, p.y - y) < reach);
    for (let k = 0; k < n && near.length; k++) {
      const p = near[Math.floor(Math.random() * near.length)];
      make(p.x + (Math.random() - 0.5) * 12, p.y + (Math.random() - 0.5) * 12, { vx: (Math.random() - 0.5) * (20 + push), vy: Math.random() * 14 - push * 0.15 });
    }
  };

  /* ── the ground: leaves pile up in columns and slide off a heap that gets too steep ── */
  const COL = 12;
  let heights = new Float32Array(0);
  const resting: Leaf[] = [];
  const settle = () => {
    const cols = Math.ceil(W / COL) + 1;
    if (heights.length !== cols) heights = new Float32Array(cols); else heights.fill(0);
    const thick = leafSize * 0.26, steep = thick * 2.8;
    resting.length = 0;
    for (const l of leaves) if (l.rest && !l.fade) resting.push(l);
    resting.sort((a, b) => a.born - b.born);
    for (const l of resting) {
      let c = Math.max(0, Math.min(cols - 1, Math.floor(l.x / COL)));
      // a leaf on a steep spot slides down to the lower side
      for (let s = 0; s < 3; s++) {
        const lh = c > 0 ? heights[c - 1] : Infinity, rh = c < cols - 1 ? heights[c + 1] : Infinity;
        if (heights[c] - Math.min(lh, rh) <= steep) break;
        c = lh < rh ? c - 1 : c + 1;
      }
      l.x += ((c + 0.5) * COL - l.x) * 0.2;
      heights[c] += thick;
      l.y += (ground - heights[c] - l.y) * 0.35;
    }
  };
  const groundAt = (x: number) => ground - (heights[Math.floor(x / COL)] ?? 0);

  /* ── the pointer ── */
  let px = -1e4, py = -1e4, lastMove = 0, down = false, downAt = 0, downX = 0, downY = 0, moved = 0;
  const local = (e: PointerEvent) => {
    const f = footer.getBoundingClientRect();
    return { x: e.clientX - f.left, y: e.clientY - f.top };
  };

  footer.addEventListener('pointermove', e => {
    const p = local(e), now = performance.now();
    const dt = Math.max(8, now - lastMove) / 1000;
    const step = Math.hypot(p.x - px, p.y - py);
    if (!reducedMotion && px > -1e3) sweep(px, py, p.x, p.y, dt);
    px = p.x; py = p.y; lastMove = now;
    if (down) moved += step;
    if (reducedMotion) return;
    footer.classList.toggle('is-over-tree', onTree(px, py));
    // through the crown: leaves come off, more for a quicker stroke
    if (onTree(px, py) && py < tree.y + tree.h * 0.6) shed(px, py, Math.min(4, Math.floor(step / 14)), Math.max(60, tree.w * 0.06));
    run();
  }, { passive: true });

  footer.addEventListener('pointerdown', e => {
    const p = local(e);
    px = p.x; py = p.y;
    if (reducedMotion) return;
    if (onTree(px, py)) {
      // the tree shakes, and a shower of leaves comes down
      treeEl.classList.remove('is-shake'); void treeEl.offsetWidth; treeEl.classList.add('is-shake');
      shed(px, py, 34, Math.max(220, tree.w * 0.25), 60);
      shed(tree.x + tree.w * 0.45, tree.y + tree.h * 0.2, 26, tree.w, 60);
      run();
      return;
    }
    // on the ground: the button held down is a rake
    if (py > ground - Math.max(80, leafSize * 4)) {
      e.preventDefault();
      down = true; downAt = performance.now(); downX = px; downY = py; moved = 0;
      footer.setPointerCapture(e.pointerId);
      footer.classList.add('is-raking');
    }
  });
  const up = () => {
    if (!down) return;
    down = false;
    footer.classList.remove('is-raking');
    // a quick click (not a drag) on the leaves throws them up
    if (performance.now() - downAt < 300 && moved < 8) {
      for (const l of leaves) {
        const d = Math.hypot(l.x - downX, l.y - downY);
        if (l.rest && d < 70) { l.rest = false; l.vy = -150 - Math.random() * 110; l.vx = (l.x - downX) * 2 + (Math.random() - 0.5) * 70; l.spin = (Math.random() - 0.5) * 3; }
      }
    }
  };
  footer.addEventListener('pointerup', up);
  footer.addEventListener('pointercancel', up);
  footer.addEventListener('pointerleave', () => { if (!down) { px = py = -1e4; } });
  footer.addEventListener('touchstart', e => {
    const f = footer.getBoundingClientRect(), t = e.touches[0];
    if (t && t.clientY - f.top > ground - Math.max(80, leafSize * 4) && leaves.some(l => l.rest)) e.preventDefault();
  }, { passive: false });

  /**
   * The pointer went from (x0, y0) to (x1, y1) among the leaves on the ground. With the button held
   * it is a rake: every leaf on its way is carried along and squeezed in toward it, so they gather
   * in a heap where it stops. Without the button it kicks them the way it went: upward, and they fly.
   */
  const sweep = (x0: number, y0: number, x1: number, y1: number, dt: number) => {
    const reach = Math.max(46, leafSize * 2.6);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const speed = Math.min(1200, len / dt);
    for (const l of leaves) {
      // only leaves lying on the ground are touched: the ones still falling from the tree just fall
      if (l.fade || !l.rest) continue;
      // the nearest point of the stroke to the leaf
      const t = Math.max(0, Math.min(1, ((l.x - x0) * dx + (l.y - y0) * dy) / (len * len)));
      const d = Math.hypot(l.x - (x0 + dx * t), l.y - (y0 + dy * t));
      if (d > reach) continue;
      const k = 1 - d / reach;
      if (down) {
        l.x = x1 + (l.x - (x0 + dx * t)) * 0.55 - (dx / len) * Math.random() * leafSize * 0.6;
        l.born = performance.now(); // raked leaves go on top of the heap
      } else if (speed > 160) {
        l.rest = false;
        // a leaf is light: kicked, it hops a little the way the pointer went and comes back down
        l.vx = (dx / len) * Math.min(220, speed * 0.2) * k + (Math.random() - 0.5) * 30;
        l.vy = -(60 + (dy < 0 ? Math.min(200, (-dy / len) * speed * 0.18) : 0)) * k - Math.random() * 30;
        l.spin = (Math.random() - 0.5) * 3;
      }
    }
  };

  /* ── drawing ── */
  const draw = (now: number, dt: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (dt) {
      let landed = false;
      inAir = 0;
      for (let i = leaves.length - 1; i >= 0; i--) {
        const l = leaves[i];
        if (l.fade) { l.fade += dt * (l.amb ? 2 : 1); if (l.fade > 1.2) { leaves.splice(i, 1); continue; } }
        if (l.rest) continue;
        inAir++;
        // a falling leaf swings gently from side to side and turns over
        l.flip += dt * (1.4 + Math.abs(l.spin) * 0.5);
        // going up, gravity and the air stop it quickly; coming down, the air holds it
        l.vy += (l.vy < 0 ? 700 : 140) * dt;
        l.vx += Math.sin(l.flip) * 26 * dt;
        const drag = Math.min(1, dt * 2.6);
        l.vx -= l.vx * drag * 0.6;
        if (l.vy > 30) l.vy -= (l.vy - 30) * drag; // the air holds it: it floats down slowly
        l.x += l.vx * dt; l.y += l.vy * dt; l.rot += l.spin * dt;
        if (l.x < 4) { l.x = 4; l.vx = Math.abs(l.vx) * 0.4; }
        if (l.x > W - 4) { l.x = W - 4; l.vx = -Math.abs(l.vx) * 0.4; }
        if (l.vy > 0 && l.y >= groundAt(l.x)) {
          l.rest = true; l.vx = 0; l.vy = 0; l.spin = 0; l.born = now;
          if (l.amb) l.fade = 0.01; else landed = true;
        }
      }
      if (landed) trimGround();
      settle();
    }
    // the ground: a soft line of earth for the leaves to lie on
    ctx.fillStyle = 'rgba(120, 84, 48, 0.35)';
    ctx.fillRect(0, ground, W, H - ground);
    for (const l of leaves) {
      const im = leafImg[l.img];
      if (!ready(im)) continue;
      ctx.globalAlpha = l.fade ? Math.max(0, 1 - l.fade / 1.2) : 1;
      // lying on the ground a leaf is seen from the side, flattened; falling, it turns over and back
      const c = Math.cos(l.rot), s = Math.sin(l.rot), tx = l.x * dpr, ty = (l.y - (l.rest ? l.size * 0.12 : 0)) * dpr;
      if (l.rest) ctx.setTransform(c * dpr, 0.55 * s * dpr, -s * dpr, 0.55 * c * dpr, tx, ty);
      else { const k = 0.35 + 0.65 * Math.abs(Math.cos(l.flip)); ctx.setTransform(c * dpr, s * dpr, -s * k * dpr, c * k * dpr, tx, ty); }
      const m = Math.max(im.naturalWidth, im.naturalHeight);
      const w = (l.size * im.naturalWidth) / m, h = (l.size * im.naturalHeight) / m;
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  };

  let running = false, visible = false, last = 0, ambient = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    // now and then a leaf comes down by itself
    ambient += dt;
    if (ambient > 0.35 && crown.length) { ambient = 0; const p = crown[Math.floor(Math.random() * crown.length)]; make(p.x, p.y, { amb: true }); }
    draw(now, dt);
    if (visible || down) requestAnimationFrame(frame);
    else running = false;
  };
  const run = () => {
    if (running || reducedMotion) return;
    running = true; last = performance.now();
    requestAnimationFrame(frame);
  };

  /* ── life cycle ── */
  const start = () => {
    TREE.w = treeEl.naturalWidth; TREE.h = treeEl.naturalHeight;
    buildMask();
    layout();
    // a few leaves are already on the ground when the visitor arrives
    for (let k = 0; k < 40; k++) leaves.push({ x: Math.random() * W, y: ground, vx: 0, vy: 0, rot: Math.random() * 6.3, spin: 0, flip: 0, size: leafSize * (0.75 + Math.random() * 0.5), img: Math.floor(Math.random() * LEAVES), rest: true, born: k, fade: 0, amb: false });
    for (let k = 0; k < 6; k++) settle();
    if (reducedMotion) draw(performance.now(), 0);
    new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) run();
    }).observe(footer);
    let lastW = footer.clientWidth;
    new ResizeObserver(() => {
      if (footer.clientWidth === lastW) return;
      lastW = footer.clientWidth;
      layout();
    }).observe(footer);
    document.fonts?.ready.then(() => layout());
    leafImg.forEach(im => im.addEventListener('load', () => reducedMotion && draw(performance.now(), 0)));
  };
  if (treeEl.complete && treeEl.naturalWidth) start();
  else treeEl.addEventListener('load', start, { once: true });
}
