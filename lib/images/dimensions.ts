// Reads an image's intrinsic size at build time (server only), so next/image gets width/height
// without editors having to type them.
import path from 'node:path';
import sharp from 'sharp';

export async function imageSize(src: string): Promise<{ width: number; height: number }> {
  const meta = await sharp(path.join(process.cwd(), 'public', src)).metadata();
  const width = meta.width ?? 1200;
  const height = meta.height ?? 800;
  // EXIF orientations 5-8 are rotated a quarter turn; the WebP variants are written upright (scripts/build-images.mjs).
  return (meta.orientation ?? 1) >= 5 ? { width: height, height: width } : { width, height };
}
