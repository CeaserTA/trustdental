export const publicApiPath = '/api/v1/public';
export const siteContentTag = 'public-site';

export function publicApiOrigin() {
  const value = process.env.PUBLIC_API_ORIGIN?.trim();
  if (!value) return undefined;

  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
    || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('PUBLIC_API_ORIGIN must be an HTTPS origin or a loopback HTTP origin.');
  }
  return { url, loopback };
}

export function staffLoginHref() {
  const api = publicApiOrigin();
  const local = api?.loopback || (!api && process.env.NODE_ENV === 'development');
  const origin = process.env.STAFF_APP_ORIGIN?.trim() || (local ? 'http://localhost:5173' : api?.url.origin);

  if (!origin) return undefined;
  const url = new URL(origin);
  if (url.username || url.password || (url.protocol !== 'http:' && url.protocol !== 'https:')) return undefined;
  return new URL('/login', url).href;
}
