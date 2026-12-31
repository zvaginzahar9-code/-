import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { handle } from './server/handler.ts';
import { handleSpec } from './server/spec-handler.ts';
import { handleStt } from './server/stt.ts';
import { handleLead } from './server/lead.ts';
import { handleTts } from './server/tts.ts';
import { buildPages, loadCatalog, stylesheet, fonts, fileOf } from './pages/render.ts';

interface Item { slug: string; mark: string; kv: number; H: number | null; h: number | null; L: number | null; mass: number | null; project: string | null }

const fmt = (n: number | null) => (n == null ? '—' : String(n).replace('.', ','));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/**
 * The rest of the page (src/app.ts) is a chunk of its own, imported by the tiny entry that draws the
 * first screen's tower. Without a hint the browser would learn about it only once the entry has run;
 * with <link rel="modulepreload" fetchpriority="low"> it downloads alongside the entry, without taking
 * bandwidth from the stylesheet and the entry that the first paint waits for.
 */
function appPreload(): Plugin {
  return {
    name: 'app-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const chunks = Object.values(ctx.bundle ?? {}).filter(c => c.type === 'chunk');
        const app = chunks.find(c => c.type === 'chunk' && c.facadeModuleId?.replace(/\\/g, '/').endsWith('/src/app.ts'));
        if (!app || app.type !== 'chunk') throw new Error('no chunk for src/app.ts');
        const byName = new Map(chunks.map(c => [c.fileName, c]));
        const files = new Set<string>();
        const walk = (f: string) => {
          if (files.has(f)) return;
          files.add(f);
          const c = byName.get(f);
          if (c?.type === 'chunk') c.imports.forEach(walk);
        };
        walk(app.fileName);
        const tags = [...files].filter(f => !html.includes(`/${f}"`)).map(f => `<link rel="modulepreload" crossorigin fetchpriority="low" href="./${f}">`).join('');
        return html.replace(/(<script type="module"[^>]*><\/script>)/, m => m + tags);
      },
    },
  };
}

/** Bakes the catalog table into the HTML, so it is indexable and works without JS. */
function catalogTable(): Plugin {
  return {
    name: 'catalog-table',
    transformIndexHtml(html) {
      const items: Item[] = JSON.parse(readFileSync(new URL('./src/data/catalog.json', import.meta.url), 'utf8'));
      const rows = items
        .map(
          it =>
            `<tr data-slug="${it.slug}" data-kv="${it.kv}"><th scope="row"><a href="/opora/${it.slug}" data-lp="/opora/${it.slug}">${esc(it.mark)}</a></th><td>${it.kv}</td><td>${fmt(it.H)}</td><td>${fmt(it.h)}</td><td>${fmt(it.L)}</td><td>${it.mass == null ? '—' : it.mass.toLocaleString('ru-RU')}</td><td>${esc(it.project ?? '—')}</td></tr>`,
        )
        .join('');
      return html.replace('<!--CATALOG_ROWS-->', rows);
    },
  };
}

/**
 * A page of its own for every tower and product, in three languages (pages/render.ts), with the
 * sitemap that lists them. Written into dist by the build; the dev server renders them on request.
 */
function productPages(): Plugin {
  const root = new URL('./', import.meta.url);
  const make = () => {
    const sheet = stylesheet(root);
    const face = fonts(root);
    return { css: face.css + sheet.css, fonts: face.files, built: buildPages(loadCatalog(root), { css: sheet.href }) };
  };
  return {
    name: 'product-pages',
    generateBundle() {
      const m = make();
      for (const [path, html] of m.built.pages) this.emitFile({ type: 'asset', fileName: fileOf(path), source: html });
      this.emitFile({ type: 'asset', fileName: 'p/page.css', source: m.css });
      for (const f of m.fonts) this.emitFile({ type: 'asset', fileName: `p/fonts/${f.name}`, source: readFileSync(f.from) });
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: m.built.sitemap });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent((req.url ?? '').split(/[?#]/)[0]).replace(/\/+$/, '');
        if (!/^\/((kk|en)\/)?(opora|izdelie|katalog)\b|^\/p\/|^\/sitemap\.xml$/.test(path)) return next();
        const m = make(); // rebuilt on each request, so edits to the data or the templates show at once
        const font = path.startsWith('/p/fonts/') ? m.fonts.find(f => `/p/fonts/${f.name}` === path) : null;
        const body = path === '/p/page.css' ? m.css : path === '/sitemap.xml' ? m.built.sitemap : font ? readFileSync(font.from) : m.built.pages.get(path);
        if (body == null) return next();
        res.setHeader('Content-Type', path.endsWith('.css') ? 'text/css; charset=utf-8' : path.endsWith('.xml') ? 'application/xml; charset=utf-8' : font ? 'font/woff2' : 'text/html; charset=utf-8');
        res.end(body);
      });
    },
  };
}

/**
 * Serves the assistant endpoints (/api/chat, /api/tts, /api/stt, /api/spec and /api/lead, Vercel Functions in production) from the
 * dev and preview servers. ASSISTANT_FAKE=1 swaps the model for a scripted double so the
 * interface can be exercised without an API key; that path does not exist in the deployed function.
 */
function assistantApi(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const fake = env.ASSISTANT_FAKE === '1' ? import('./tests/fake-model.ts').then(m => m.demoClient().client) : null;
  const middleware: Connect.NextHandleFunction = async (req, res: ServerResponse, next) => {
    const tts = req.url?.startsWith('/api/tts');
    const stt = req.url?.startsWith('/api/stt');
    const spec = req.url?.startsWith('/api/spec');
    const lead = req.url?.startsWith('/api/lead');
    if (!req.url?.startsWith('/api/chat') && !tts && !stt && !spec && !lead) return next();
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > (spec ? 4_500_000 : stt ? 1_600_000 : 200_000)) {
          res.statusCode = 413;
          return void res.end();
        }
        chunks.push(c as Buffer);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);
      const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body, signal: abort.signal });
      const client = await fake;
      const response = lead ? await handleLead(request, { env }) : spec ? await handleSpec(request, { env }) : stt ? await handleStt(request, { env }) : tts ? await handleTts(request, { env }) : await handle(request, client ? { env: { ...env, ASSISTANT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'fake' }, createClient: () => client, limit: () => ({ ok: true, retryAfter: 0 }) } : { env });
      res.statusCode = response.status;
      response.headers.forEach((v, k) => res.setHeader(k, v));
      if (!response.body) return void res.end();
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
      res.end();
    } catch {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  };
  return {
    name: 'assistant-api',
    configureServer: server => void server.middlewares.use(middleware),
    configurePreviewServer: server => void server.middlewares.use(middleware),
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [catalogTable(), productPages(), appPreload(), assistantApi(mode)],
  build: {
    target: 'es2020',
    assetsInlineLimit: 2048,
  },
  server: { host: true },
  // same security headers as production (vercel.json), so `npm run preview` catches CSP breakage
  preview: {
    headers: Object.fromEntries(
      (JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')).headers[0].headers as { key: string; value: string }[])
        .map(h => [h.key, h.key === 'Content-Security-Policy' ? h.value.replace('; upgrade-insecure-requests', '') : h.value]),
    ),
  },
}));
