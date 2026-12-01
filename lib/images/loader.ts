// Next.js custom image loader for the static export. Images under /images/ are pre-resized at
// build time by scripts/build-images.mjs into /img/<path>-<width>.webp; next/image picks the
// width for each device. Other sources are returned unchanged.
// No imports, so node:test can load this file directly.

export function imageVariantPath(src: string, width: number): string {
  if (!src.startsWith('/images/')) return src;
  const base = src.slice('/images/'.length).replace(/\.[a-z0-9]+$/i, '');
  return `/img/${base}-${width}.webp`;
}

export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  return imageVariantPath(src, width);
}
