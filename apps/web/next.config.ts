import type { NextConfig } from 'next';

// Static export only (ADR 0001 §4.1, SKILL.md §2.3): no API routes, server actions,
// middleware or server cookies. `next build` refuses those features under `output: 'export'`.
const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: false,
  reactStrictMode: true,
  poweredByHeader: false,
  // No image optimizer in a static export; images are pre-sized in public/images.
  images: { unoptimized: true },
};

export default nextConfig;
