// Writes src/data/site.json: the text of index.html cut into blocks with their place on the page
// (server/site-text.ts). The assistant searches it (server/site.ts). Run after changing the page:
//   node scripts/site_index.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { indexPage } from '../server/site-text.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export const siteIndexJson = () => `${JSON.stringify(indexPage(readFileSync(`${root}index.html`, 'utf8')), null, 1)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const json = siteIndexJson();
  writeFileSync(`${root}src/data/site.json`, json);
  console.log(`src/data/site.json: ${JSON.parse(json).length} blocks`);
}
