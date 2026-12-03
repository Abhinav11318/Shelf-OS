// Enforces the PRD §9.1 budget: initial application JS <= 250 KB gzip.
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const dir = new URL('../dist/shelfos/browser/', import.meta.url);
const html = readFileSync(new URL('index.html', dir), 'utf8');
const initial = [...html.matchAll(/<script src="([^"]+\.js)"/g)].map((m) => m[1]);
const preload = [...html.matchAll(/<link rel="modulepreload" href="([^"]+\.js)"/g)].map((m) => m[1]);
const files = [...new Set([...initial, ...preload])].filter((f) => readdirSync(dir).includes(f));
const total = files.reduce((n, f) => n + gzipSync(readFileSync(new URL(f, dir))).length, 0);
const kb = (total / 1024).toFixed(1);
console.log(`initial JS (gzip): ${kb} KB across ${files.length} file(s)`);
if (total > 250 * 1024) {
  console.error('Initial JS exceeds the 250 KB gzip budget');
  process.exit(1);
}
