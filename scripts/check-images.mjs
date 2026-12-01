#!/usr/bin/env node
// CI check for uploaded images under public/images/ (specs/06 §5):
// allowed formats only, lowercase-hyphen file names (no personal names by convention),
// at most 5 MB each, and no animated or huge images.
// Usage: node scripts/check-images.mjs [dir]

import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_PIXELS = 40_000_000;
const ALLOWED = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+$/;

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (!entry.name.startsWith('.')) yield full;
  }
}

export async function checkImages(dir = 'public/images') {
  const problems = [];
  for (const file of walk(dir)) {
    const name = path.basename(file);
    const ext = path.extname(name).toLowerCase();
    if (!ALLOWED.has(ext)) {
      problems.push(`${file}: format ${ext || '(none)'} is not allowed (use JPG, PNG or WebP)`);
      continue;
    }
    if (!NAME_RE.test(name)) problems.push(`${file}: use lowercase letters, numbers and hyphens only`);
    const { size } = statSync(file);
    if (size > MAX_BYTES) problems.push(`${file}: ${(size / 1024 / 1024).toFixed(1)} MB is over the 5 MB limit`);
    try {
      const meta = await sharp(file).metadata();
      if ((meta.pages ?? 1) > 1) problems.push(`${file}: animated images are not allowed`);
      if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_PIXELS) problems.push(`${file}: image is too large (over 40 megapixels)`);
    } catch {
      problems.push(`${file}: not a readable image`);
    }
  }
  return problems;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const problems = await checkImages(process.argv[2]);
  if (problems.length) {
    console.error(`Image check failed:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('Image check passed.');
}
