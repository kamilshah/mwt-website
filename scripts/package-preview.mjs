#!/usr/bin/env node
// Copies the Next.js static export (out/) to dist/, adds BUILD_VERSION.txt when
// BUILD_VERSION is set, then zips dist/ into dist/preview.zip, the artifact the Build on Pass jobs (E2E, quality report, preview deploy) share.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'out');
const distDir = path.join(root, 'dist');

if (!fs.existsSync(path.join(outDir, 'index.html'))) {
  console.error('out/index.html not found. Run `next build` first.');
  process.exit(1);
}

fs.rmSync(distDir, { recursive: true, force: true });
fs.cpSync(outDir, distDir, { recursive: true });

if (process.env.BUILD_VERSION) {
  fs.writeFileSync(path.join(distDir, 'BUILD_VERSION.txt'), `${process.env.BUILD_VERSION}\n`);
}

execFileSync('zip', ['-q', '-r', 'preview.zip', '.', '-x', 'preview.zip'], { cwd: distDir, stdio: 'inherit' });
console.log(`Packaged ${path.relative(root, distDir)}/ and dist/preview.zip`);
