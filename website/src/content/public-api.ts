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
