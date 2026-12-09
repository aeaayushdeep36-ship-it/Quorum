import { TOKEN_PATTERN } from './tokens';

export const DEVICE_COOKIE = '__Host-et_device';
const MAX_AGE_SECONDS = 34_560_000; // 400 days, the maximum modern browsers honour

const ATTRS = 'HttpOnly; Secure; SameSite=Lax; Path=/';

export function serializeDeviceCookie(token: string): string {
  return `${DEVICE_COOKIE}=${token}; ${ATTRS}; Max-Age=${MAX_AGE_SECONDS}`;
}

export function serializeClearedCookie(): string {
  return `${DEVICE_COOKIE}=; ${ATTRS}; Max-Age=0`;
}

/** Returns a well-formed device token from the Cookie header, or null. */
export function readDeviceToken(request: Request): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() !== DEVICE_COOKIE) continue;
    const value = part.slice(idx + 1).trim();
    return TOKEN_PATTERN.test(value) ? value : null;
  }
  return null;
}
