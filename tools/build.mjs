import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const template = read('src/index.template.html');
const css = read('src/styles.css');
const model = read('src/model.js');
const app = read('src/app.js');

const html = template
  .replace('/*__STYLES__*/', () => css)
  .replace('/*__MODEL__*/', () => model)
  .replace('/*__APP__*/', () => app);

const out = join(root, 'index.html');
writeFileSync(out, html, 'utf8');
// A descriptive copy is convenient when sharing the standalone page.
const friendly = join(root, '三元共晶立体相图.html');
writeFileSync(friendly, html, 'utf8');
console.log(`Wrote ${out} and ${friendly} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB)`);
