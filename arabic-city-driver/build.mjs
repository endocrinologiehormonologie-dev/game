#!/usr/bin/env node
// Bundles src/main.js (ES modules) into a single self-contained index.html.
// Usage: node build.mjs [--minify]

import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const minify = process.argv.includes('--minify');

const result = await build({
  entryPoints: [join(root, 'src/main.js')],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify,
  write: false,
  legalComments: 'none',
  logLevel: 'warning',
});

const js = result.outputFiles[0].text;
const template = readFileSync(join(root, 'index.template.html'), 'utf8');
const html = template.replace('/*__APP__*/', () => js);
writeFileSync(join(root, 'index.html'), html);
console.log(`Built index.html (${(html.length / 1024).toFixed(1)} KB, minify=${minify})`);
