#!/usr/bin/env node
// Pre-generates responsive WebP variants for every image under public/images/ into public/img/
// (git-ignored), one per width in lib/images/sizes.json, for the custom next/image loader.
// - never enlarges an image (small originals are written at their own width)
// - honours EXIF orientation, then drops all metadata (EXIF, GPS location, camera details)
// - skips variants that are newer than their source (fast rebuilds)
// Usage: node scripts/build-images.mjs [sourceDir] [outDir]

import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import sizes from '../lib/images/sizes.json' with { type: 'json' };

export const WIDTHS = [...new Set([...sizes.imageSizes, ...sizes.deviceSizes])].sort((a, b) => a - b);
export const SOURCE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (SOURCE_EXT.has(path.extname(entry.name).toLowerCase())) yield full;
  }
}

export async function buildImages({ sourceDir = 'public/images', outDir = 'public/img', widths = WIDTHS, log = console.log } = {}) {
  let written = 0;
  let skipped = 0;
  for (const file of walk(sourceDir)) {
    const rel = path.relative(sourceDir, file).replace(/\.[a-z0-9]+$/i, '');
    const sourceTime = statSync(file).mtimeMs;
    for (const width of widths) {
      const out = path.join(outDir, `${rel}-${width}.webp`);
      if (existsSync(out) && statSync(out).mtimeMs >= sourceTime) {
        skipped += 1;
        continue;
      }
      mkdirSync(path.dirname(out), { recursive: true });
      // sharp writes no metadata unless asked to, so EXIF and GPS data are removed.
      await sharp(file).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toFile(out);
      written += 1;
    }
  }
  log(`Images: ${written} variant(s) written, ${skipped} up to date.`);
  return { written, skipped };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [sourceDir, outDir] = process.argv.slice(2);
  await buildImages({ sourceDir, outDir });
}
