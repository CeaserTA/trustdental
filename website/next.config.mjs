/**
 * Plain ESM Next.js config so production startup on CloudLinux/GLIBC 2.28
 * does not need SWC to transpile a TypeScript config file at runtime.
 */

function publicApiOrigin() {
  const value = process.env.PUBLIC_API_ORIGIN?.trim();
  if (!value) return undefined;

  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
  ) {
    throw new Error('PUBLIC_API_ORIGIN must be an HTTPS origin or a loopback HTTP origin.');
  }
  return { url, loopback };
}

const api = publicApiOrigin();

/** @type {import('next').NextConfig} */
const config = {
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  images: {
    unoptimized: true,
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
        {
          key: 'Content-Security-Policy',
          value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
            "style-src 'self' 'unsafe-inline'",
            ["img-src 'self' data:", api?.url.origin].filter(Boolean).join(' '),
            ["connect-src 'self' https://challenges.cloudflare.com", api?.url.origin].filter(Boolean).join(' '),
            'frame-src https://challenges.cloudflare.com https://maps.google.com https://www.google.com',
            "frame-ancestors 'none'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
          ].join('; '),
        },
      );
    }
    return [{ source: '/:path*', headers: security }];
  },
};

export default config;
