// Build-time image pipeline: loader paths, WebP variants without metadata, and the upload check.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { imageVariantPath } from '../../lib/images/loader.ts';

// sharp is a dev dependency. The "Unit Tests" workflow runs without installing dependencies and sets
// NO_DEPS_TESTS=1, so only there the sharp-based tests skip. Anywhere else a missing sharp fails the
// tests instead of hiding them (T-041).
let sharp;
let buildImages;
let WIDTHS = [];
let checkImages;
try {
  sharp = (await import('sharp')).default;
  ({ buildImages, WIDTHS } = await import('../../scripts/build-images.mjs'));
  ({ checkImages } = await import('../../scripts/check-images.mjs'));
} catch {
  sharp = undefined;
}
const NO_DEPS = process.env.NO_DEPS_TESTS === '1';
const needsSharp = { skip: !sharp && NO_DEPS ? 'dependencies are not installed in this job (NO_DEPS_TESTS=1)' : false };

describe('image test dependencies (T-041)', () => {
  it('has sharp installed, unless this is the no-dependencies job', () => {
    assert.ok(sharp || NO_DEPS, 'sharp is missing: run npm ci (the image tests must not be skipped silently)');
  });
});

let dir;
before(async () => {
  if (!sharp) return;
  dir = mkdtempSync(join(tmpdir(), 'mwt-images-'));
  mkdirSync(join(dir, 'src', 'campaigns'), { recursive: true });
  // A 300x200 JPEG carrying EXIF metadata (orientation + a description), standing in for a camera photo.
  await sharp({ create: { width: 300, height: 200, channels: 3, background: '#15803d' } })
    .jpeg()
    .withMetadata({ orientation: 1, exif: { IFD0: { ImageDescription: 'camera details' } } })
    .toFile(join(dir, 'src', 'campaigns', 'water-well-1.jpg'));
});
after(() => dir && rmSync(dir, { recursive: true, force: true }));

describe('image loader', () => {
  it('maps local images to their pre-resized WebP variant', () => {
    assert.equal(imageVariantPath('/images/mwt-logo.png', 128), '/img/mwt-logo-128.webp');
    assert.equal(imageVariantPath('/images/campaigns/water-well-1.jpg', 640), '/img/campaigns/water-well-1-640.webp');
  });

  it('leaves other sources alone', () => {
    assert.equal(imageVariantPath('/favicon.ico', 64), '/favicon.ico');
  });
});

describe('build-images', needsSharp, () => {
  it('writes one WebP per configured width, never enlarging, with metadata removed', async () => {
    const out = join(dir, 'out');
    const { written } = await buildImages({ sourceDir: join(dir, 'src'), outDir: out, log: () => {} });
    assert.equal(written, WIDTHS.length);
    for (const w of WIDTHS) assert.ok(existsSync(join(out, 'campaigns', `water-well-1-${w}.webp`)), `width ${w}`);
    const small = await sharp(join(out, 'campaigns', 'water-well-1-128.webp')).metadata();
    assert.equal(small.format, 'webp');
    assert.equal(small.width, 128);
    const big = await sharp(join(out, 'campaigns', 'water-well-1-1920.webp')).metadata();
    assert.equal(big.width, 300, 'small originals are not enlarged');
    assert.equal(big.exif, undefined, 'EXIF (and any GPS location) is removed');
  });

  it('skips variants that are already up to date', async () => {
    const out = join(dir, 'out');
    const { written, skipped } = await buildImages({ sourceDir: join(dir, 'src'), outDir: out, log: () => {} });
    assert.equal(written, 0);
    assert.equal(skipped, WIDTHS.length);
  });
});

describe('check-images', needsSharp, () => {
  it('accepts a well-named image and the real logo', async () => {
    assert.deepEqual(await checkImages(join(dir, 'src')), []);
    assert.deepEqual(await checkImages('public/images'), []);
  });

  it('rejects bad names, formats and unreadable files', async () => {
    const bad = join(dir, 'bad');
    mkdirSync(bad, { recursive: true });
    await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toFile(join(bad, 'My Photo.png'));
    writeFileSync(join(bad, 'notes.gif'), 'GIF89a');
    writeFileSync(join(bad, 'broken.jpg'), 'not an image');
    const problems = (await checkImages(bad)).join('\n');
    assert.match(problems, /My Photo\.png: use lowercase/);
    assert.match(problems, /notes\.gif: format \.gif is not allowed/);
    assert.match(problems, /broken\.jpg: not a readable image/);
  });
});
