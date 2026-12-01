// Reads an image's intrinsic size at build time (server only), so next/image gets width/height
// without editors having to type them.
import path from 'node:path';
import sharp from 'sharp';

export async function imageSize(src: string): Promise<{ width: number; height: number }> {
  const meta = await sharp(path.join(process.cwd(), 'public', src)).metadata();
  return { width: meta.width ?? 1200, height: meta.height ?? 800 };
}
