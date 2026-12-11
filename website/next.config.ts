import type { NextConfig } from 'next';
import { publicApiOrigin } from './src/content/public-api';

const api = publicApiOrigin();

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  images: {
    remotePatterns: api ? [new URL('/api/v1/public/media/*', api.url)] : [],
    maximumRedirects: 0,
    dangerouslyAllowLocalIP: api?.loopback ?? false,
  },
  async headers() {
    const security = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ];
    if (process.env.NODE_ENV === 'production') {
      security.push(
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        { key: 'Content-Security-Policy', value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
          "style-src 'self' 'unsafe-inline'",
          ["img-src 'self' data:", api?.url.origin].filter(Boolean).join(' '),
          ["connect-src 'self' https://challenges.cloudflare.com", api?.url.origin].filter(Boolean).join(' '),
          "frame-src https://challenges.cloudflare.com https://maps.google.com https://www.google.com",
          "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
        ].join('; ') },
      );
    }
    return [{ source: '/:path*', headers: security }];
  },
};

export default config;
