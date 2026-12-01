import type { NextConfig } from 'next';

// Static export: `next build` writes the site to `out/`, which
// scripts/package-preview.mjs copies to `dist/` for Cloudflare Pages / Drive previews.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
