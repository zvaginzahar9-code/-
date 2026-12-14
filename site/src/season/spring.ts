/**
 * Spring at the foot of the page: a meadow grows along the bottom of the big
 * "Энергоконструкция", and one big tree stands at the right edge with its branches reaching across
 * to the left. Where the pointer passes over the meadow, flowers grow out of the grass and slowly
 * fade back into it; where it passes near the branches, the tree comes into blossom and drops petals.
 * Pictures: public/season/spring (3D renders made for the site). The points on the branches where
 * blossoms open are in spring-branches.json (fractions of tree.webp, x and y in turn).
 * With reduced motion the scene stays still: the tree in full blossom over a quiet meadow.
 */
import './poster.css';
import './spring.css';
import { reducedMotion } from '../core/env';
import { fitWordmark } from '../ui/wordmark';
import BRANCHES from './spring-branches.json';

const BASE = `${import.meta.env.BASE_URL}season/spring/`;
const TREE = { w: 1524, h: 1009 }; // tree.webp
const BLOSSOMS = ['blossom-1', 'blossom-2', 'blossom-3', 'blossom-4', 'cluster-1', 'cluster-2', 'cluster-3', 'cluster-4'];
const MEADOW = ['tulip', 'daisy', 'poppy', 'forgetmenot'];

interface Blossom { k: number; x: number; y: number; img: number; size: number; rot: number; openAt: number }
interface Flower { x: number; img: number; h: number; lean: number; born: number; life: number }
interface Petal { x: number; y: number; vx: number; vy: number; rot: number; spin: number; size: number; img: number; landed: number }
interface Blade { x: number; h: number; lean: number; color: string; front: boolean }

const load = (name: string) => {
  const im = new Image();
  im.decoding = 'async';
  im.src = `${BASE}${name}.webp`;
  return im;
};

export function mount(footer: HTMLElement) {
  if (footer.querySelector('.spr-scene')) return;
  const word = footer.querySelector<HTMLElement>('.ftr__word');
  if (!word) return;
  footer.classList.add('ftr--poster', 'ftr--spring');
  fitWordmark(word);

  const scene = document.createElement('div');
  scene.className = 'spr-scene';
  scene.setAttribute('aria-hidden', 'true');
  scene.innerHTML = `<img class="spr-tree" src="${BASE}tree.webp" alt="" draggable="false" decoding="async"><canvas class="spr-canvas"></canvas>`;
  footer.append(scene);
  const treeEl = scene.querySelector<HTMLImageElement>('.spr-tree')!;
  const canvas = scene.querySelector<HTMLCanvasElement>('.spr-canvas')!;
  const ctx = canvas.getContext('2d')!;
  const blossomImg = BLOSSOMS.map(load);
  const meadowImg = MEADOW.map(load);

  /* ── geometry ── */
  let W = 0, H = 0, dpr = 1, ground = 0, grassH = 60, room = 0;
  let tree = { x: 0, y: 0, w: 0, h: 0 };
  let wordBox = { x: 0, y: 0, w: 0, h: 0 };
  let blossoms: Blossom[] = [];
  let blades: Blade[] = [];
  const opened = new Set<number>(); // which blossoms are open: kept across a resize

  const layout = () => {
    W = footer.clientWidth;
    const narrow = W < 700;
    // the tree reaches across almost the whole width but is not taller than 80% of the screen;
    // on a wide and low screen it is stretched sideways (at most 1.45 times)
    const maxH = window.innerHeight * (narrow ? 0.6 : 0.8);
    let tw = W * (narrow ? 1.1 : 0.97), th = (tw * TREE.h) / TREE.w;
    if (th > maxH) { th = maxH; tw = Math.min(tw, ((th * TREE.w) / TREE.h) * 1.45); }
    // the trunk stands partly past the right edge, and the name ends before it
    const shift = tw * 0.05;
    word.style.marginRight = `${Math.max(0, tw * 0.13 - shift - 16)}px`;
    fitWordmark(word);
    // the footer grows for the tree: its height without the room added for it last time
    const base = footer.offsetHeight - room;
    room = Math.max(0, Math.ceil(th + 8) - base);
    footer.style.setProperty('--spr-room', `${room}px`);
    H = base + room;
    ground = H - Math.max(6, H * 0.008);
    tree = { x: W - tw + shift, y: ground - th, w: tw, h: th };
    Object.assign(treeEl.style, { left: `${tree.x}px`, top: `${tree.y}px`, width: `${tw}px`, height: `${th}px` });

    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const f = footer.getBoundingClientRect(), r = word.getBoundingClientRect();
    wordBox = { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height };
    grassH = Math.max(34, Math.min(96, wordBox.h * 0.26));

    // blossoms sit on the points of the branches, each with its own picture, size and turn
    const size = Math.max(14, Math.min(46, tw * 0.026));
    // no blossom over the contacts: the text of the footer stays readable
    // (the boxes of the words themselves, line by line: a paragraph's box is as wide as its column)
    const text = [...footer.querySelectorAll<HTMLElement>('.ftr__col')].flatMap(el => {
      const words: DOMRect[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        words.push(...range.getClientRects());
      }
      return words.filter(t => t.width && t.height).map(t => ({ l: t.left - f.left - size * 0.6, r: t.right - f.left + size * 0.6, t: t.top - f.top - size * 0.6, b: t.bottom - f.top + size * 0.5 }));
    });
    blossoms = [];
    for (let i = 0; i < BRANCHES.length; i += 2) {
      const k = i / 2;
      const rnd = hash(k);
      const x = tree.x + BRANCHES[i] * tw, y = tree.y + BRANCHES[i + 1] * th;
      if (text.some(t => x > t.l && x < t.r && y > t.t && y < t.b)) continue;
      blossoms.push({
        x, y, k,
        img: Math.floor(rnd * BLOSSOMS.length), size: size * (0.75 + hash(k + 99) * 0.55), rot: (hash(k + 7) - 0.5) * 1.6,
        openAt: opened.has(k) || reducedMotion ? -1e6 : Infinity,
      });
    }
    // the meadow: blades of grass every few pixels, a darker row behind and a lighter one in front
    blades = [];
    const step = narrow ? 5 : 4;
    for (let x = -10, k = 0; x < W + 10; x += step, k++) {
      const front = k % 2 === 0;
      const g = hash(k * 3.1);
      blades.push({ x: x + hash(k + 0.5) * step, h: grassH * (front ? 0.45 + g * 0.5 : 0.6 + g * 0.55), lean: (hash(k * 1.7) - 0.5) * 0.5, color: GREENS[Math.floor(hash(k * 2.3) * GREENS.length)][front ? 1 : 0], front });
    }
    if (reducedMotion) draw(performance.now());
  };

  /* ── what lives on the meadow ── */
  const flowers: Flower[] = [];
  const petals: Petal[] = [];
  const growFlower = (x: number, now: number) => {
    if (flowers.length > 70) flowers.shift();
    flowers.push({ x, img: Math.floor(Math.random() * MEADOW.length), h: grassH * (1.15 + Math.random() * 0.75), lean: (Math.random() - 0.5) * 0.3, born: now, life: 6000 + Math.random() * 4000 });
  };
  const dropPetal = (x: number, y: number) => {
    if (petals.length > 160) petals.shift();
    petals.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: 14 + Math.random() * 22, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 3, size: 7 + Math.random() * 7, img: Math.floor(Math.random() * 4), landed: 0 });
  };

  /* ── drawing ── */
  let px = -1e4, py = -1e4, wind = 0;
  const drawGrass = (front: boolean, t: number) => {
    for (const b of blades) {
      if (b.front !== front) continue;
      // the grass sways in the wind and parts around the pointer
      const near = Math.abs(px - b.x) < 70 && py > ground - grassH * 2.2 ? (1 - Math.abs(px - b.x) / 70) * Math.sign(b.x - px || 1) : 0;
      const sway = Math.sin(t / 900 + b.x * 0.012) * 0.12 + wind * 0.1 + b.lean + near * 0.9;
      const tipX = b.x + sway * b.h, tipY = ground - b.h * (1 - Math.abs(near) * 0.25);
      ctx.beginPath();
      ctx.moveTo(b.x - 2.2, ground + 2);
      ctx.quadraticCurveTo(b.x + sway * b.h * 0.35, ground - b.h * 0.55, tipX, tipY);
      ctx.quadraticCurveTo(b.x + sway * b.h * 0.35 + 1, ground - b.h * 0.5, b.x + 2.2, ground + 2);
      ctx.fillStyle = b.color;
      ctx.fill();
    }
  };

  const drawFlower = (fl: Flower, now: number) => {
    const im = meadowImg[fl.img];
    if (!im.complete || !im.naturalWidth) return;
    const age = now - fl.born;
    // grows out of the grass with a little overshoot, sways, then slowly sinks back and fades
    const grow = easeBack(Math.min(1, age / 900));
    const fade = age > fl.life ? Math.max(0, 1 - (age - fl.life) / 1600) : 1;
    if (fade <= 0) return;
    const h = fl.h * grow * (0.7 + 0.3 * fade), w = (h * im.naturalWidth) / im.naturalHeight;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(fl.x, ground + 3);
    ctx.rotate(fl.lean + Math.sin(now / 1100 + fl.x * 0.03) * 0.05);
    ctx.drawImage(im, -w / 2, -h, w, h);
    ctx.restore();
  };

  const drawBlossom = (b: Blossom, now: number) => {
    const age = (now - b.openAt) / 320;
    if (age <= 0) return;
    const im = blossomImg[b.img];
    if (!im.complete || !im.naturalWidth) return;
    const s = b.size * easeBack(Math.min(1, age));
    const w = (s * im.naturalWidth) / im.naturalHeight;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rot + Math.sin(now / 1300 + b.x * 0.01) * 0.06);
    ctx.drawImage(im, -w / 2, -s / 2, w, s);
    ctx.restore();
  };

  const drawPetal = (p: Petal) => {
    const im = blossomImg[p.img];
    if (!im.complete || !im.naturalWidth) return;
    ctx.save();
    ctx.globalAlpha = p.landed ? Math.max(0, 1 - p.landed / 2.5) : 0.95;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.rot))); // a petal turning over as it falls
    ctx.drawImage(im, -p.size / 2, -p.size / 2, p.size, p.size);
    ctx.restore();
  };

  let lastT = 0;
  const draw = (now: number) => {
    const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016);
    lastT = now;
    wind = Math.sin(now / 2600) * 0.6 + Math.sin(now / 1100) * 0.2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (const b of blossoms) drawBlossom(b, now);
    drawGrass(false, now);
    for (let i = flowers.length - 1; i >= 0; i--) {
      if (now - flowers[i].born > flowers[i].life + 1600) { flowers.splice(i, 1); continue; }
    }
    for (const fl of flowers) drawFlower(fl, now);
    drawGrass(true, now);
    for (let i = petals.length - 1; i >= 0; i--) {
      const p = petals[i];
      if (p.landed) {
        p.landed += dt;
        if (p.landed > 2.5) { petals.splice(i, 1); continue; }
      } else {
        p.vx += (Math.sin(now / 500 + p.size) * 20 + wind * 10) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
        if (p.y > ground - Math.random() * grassH * 0.5) p.landed = 0.01;
        if (p.x < -20 || p.x > W + 20) { petals.splice(i, 1); continue; }
      }
      drawPetal(p);
    }
  };

  let running = false, visible = false, ambient = 0;
  const frame = (now: number) => {
    // now and then a petal falls from an open blossom on its own
    ambient += 1;
    if (ambient > 40 && opened.size) {
      ambient = 0;
      const open = blossoms.filter(b => opened.has(b.k));
      const b = open[Math.floor(Math.random() * open.length)];
      if (b) dropPetal(b.x, b.y);
    }
    draw(now);
    if (visible) requestAnimationFrame(frame);
    else running = false;
  };
  const run = () => {
    if (running || reducedMotion) return;
    running = true; lastT = performance.now();
    requestAnimationFrame(frame);
  };

  /* ── the pointer: flowers on the meadow, blossom on the branches ── */
  let lastGrow = -1e4;
  const touch = (cx: number, cy: number) => {
    const f = footer.getBoundingClientRect();
    px = cx - f.left; py = cy - f.top;
    if (reducedMotion) return;
    const now = performance.now();
    // the meadow is the lower part of the name and the grass under it
    if (py > wordBox.y + wordBox.h * 0.35 && Math.abs(px - lastGrow) > 26) {
      lastGrow = px;
      growFlower(px + (Math.random() - 0.5) * 18, now);
    }
    // the blossom opens around the pointer like a wave: the nearest first
    const reach = Math.max(120, tree.w * 0.11);
    blossoms.forEach(b => {
      if (opened.has(b.k)) return;
      const d = Math.hypot(b.x - px, b.y - py);
      if (d > reach) return;
      opened.add(b.k);
      b.openAt = now + d * 0.7 + Math.random() * 40;
      if (Math.random() < 0.25) setTimeout(() => dropPetal(b.x, b.y), d * 0.7 + 300);
    });
    // passing through blossom already open shakes a few petals loose
    for (const b of blossoms) {
      if (opened.has(b.k) && now > b.openAt + 320 && Math.hypot(b.x - px, b.y - py) < 30 && Math.random() < 0.3) dropPetal(b.x, b.y);
    }
  };
  footer.addEventListener('pointermove', e => touch(e.clientX, e.clientY), { passive: true });
  footer.addEventListener('pointerdown', e => touch(e.clientX, e.clientY), { passive: true });
  footer.addEventListener('pointerleave', () => { px = py = -1e4; });

  /* ── life cycle: nothing runs until the footer is on screen ── */
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) run();
  }).observe(footer);
  let lastW = 0;
  new ResizeObserver(() => {
    if (footer.clientWidth === lastW) return; // the footer growing for the tree is not a resize
    lastW = footer.clientWidth;
    layout();
  }).observe(footer);
  document.fonts?.ready.then(() => layout());
  let vw = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === vw) return;
    vw = window.innerWidth;
    layout();
  });
  [...blossomImg, ...meadowImg].forEach(im => im.addEventListener('load', () => reducedMotion && draw(performance.now())));
  layout();
}

/* greens of the grass: [behind, in front] */
const GREENS = [['#2f5a2a', '#4f8a35'], ['#335f2c', '#5c9a3a'], ['#2a5226', '#467e30'], ['#3a6a2f', '#6aa845']];

/** A steady pseudo-random number in [0, 1) for a number: the same blades and blossoms after a resize. */
function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Ease out with a small overshoot: a bud popping open, a flower springing up. */
function easeBack(t: number) {
  const c = 1.7;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}
