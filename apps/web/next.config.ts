import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Shared UI is consumed as TypeScript source.
  transpilePackages: ['@sarfaesi/ui'],
  typedRoutes: false,
};

export default config;
