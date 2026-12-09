import type { HandlerContext } from './env';
import {
  ForbiddenError,
  MethodNotAllowedError,
  toHttpResponse,
  UnsupportedMediaTypeError,
} from './errors';
import { assertDeclaredSize, hasBody, isJsonContentType } from './http';
import { resolveUser } from './identity/users';

/** Routes that never need the caller's identity; skipping saves a D1 read. */
const ANONYMOUS_ROUTES = new Set(['/api/health', '/api/username-check', '/api/recover']);

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

export const CLIENT_HEADER = 'X-EventTrio-Client';

/** CSRF defence for cookie-authenticated mutations. Throws `ForbiddenError` or 415/413. */
export function assertSameOriginMutation(request: Request): void {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin !== null) {
    if (origin !== url.origin) throw new ForbiddenError('CROSS_ORIGIN_BLOCKED');
  } else if (request.headers.get('Sec-Fetch-Site') !== 'same-origin') {
    throw new ForbiddenError('CROSS_ORIGIN_BLOCKED');
  }
  if (request.headers.get(CLIENT_HEADER) !== 'web')
    throw new ForbiddenError('CLIENT_HEADER_REQUIRED');
  if (hasBody(request)) {
    assertDeclaredSize(request);
    if (!isJsonContentType(request)) throw new UnsupportedMediaTypeError();
  }
}

export function applyApiHeaders(response: Response, setCookie: string | undefined): Response {
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) out.headers.set(name, value);
  const cacheControl = out.headers.get('Cache-Control') ?? '';
  if (!cacheControl.includes('no-store')) out.headers.set('Cache-Control', 'no-store');
  const vary = out.headers.get('Vary');
  out.headers.set('Vary', vary && !/cookie/i.test(vary) ? `${vary}, Cookie` : (vary ?? 'Cookie'));
  if (setCookie) out.headers.append('Set-Cookie', setCookie);
  return out;
}

/**
 * Wraps every `/api/*` request: origin and CSRF checks, identity resolution, error mapping
 * and security headers. `next` invokes the matched route.
 */
export async function handleApiRequest(
  ctx: HandlerContext,
  next: () => Promise<Response>,
  now: () => Date = () => new Date(),
): Promise<Response> {
  try {
    const { request } = ctx;
    const method = request.method.toUpperCase();
    if (method === 'OPTIONS') throw new MethodNotAllowedError(['GET', 'POST', 'PATCH', 'DELETE']);
    if (method !== 'GET' && method !== 'HEAD') assertSameOriginMutation(request);

    const path = new URL(request.url).pathname;
    if (!ANONYMOUS_ROUTES.has(path)) {
      const identity = await resolveUser(request, ctx.env, now());
      if (identity) {
        ctx.data.user = identity.user;
        ctx.data.tokenHash = identity.tokenHash;
        if (identity.setCookie) ctx.data.setCookie = identity.setCookie;
      }
    }
    const response = await next();
    return applyApiHeaders(response, ctx.data.setCookie);
  } catch (err) {
    return applyApiHeaders(toHttpResponse(err), ctx.data.setCookie);
  }
}
