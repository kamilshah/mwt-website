import type { NextConfig } from 'next';
import sizes from './lib/images/sizes.json';

// Static export: `next build` writes the site to `out/`, which
// scripts/package-preview.mjs copies to `dist/` for Cloudflare Pages / Drive previews.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  // Images are pre-resized at build time (scripts/build-images.mjs); see lib/images/loader.ts.
  images: {
    loader: 'custom',
    loaderFile: './lib/images/loader.ts',
    deviceSizes: sizes.deviceSizes,
    imageSizes: sizes.imageSizes,
  },
  poweredByHeader: false,
};

export default nextConfig;
