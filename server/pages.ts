import type { Env, HandlerContext, RequestData } from './env';
import { MethodNotAllowedError, NotFoundError } from './errors';
import type { Method, RouteHandlers } from './routes';

type PagesContext = EventContext<Env, string, Record<string, unknown>>;

/** Adapts a Pages `EventContext` to the narrow context the handlers use. */
export function toHandlerContext(c: PagesContext): HandlerContext {
  const data = c.data as unknown as RequestData;
  data.user ??= null;
  data.tokenHash ??= null;
  return {
    request: c.request,
    env: c.env,
    params: c.params as Record<string, string | string[] | undefined>,
    data,
    waitUntil: (p) => c.waitUntil(p),
  };
}

/** Builds a Pages `onRequest` that dispatches by HTTP method. Errors are mapped by middleware. */
export function pagesRoute(handlers: RouteHandlers): PagesFunction<Env> {
  return async (c) => {
    const method = c.request.method.toUpperCase();
    const handler = handlers[method as Method];
    if (!handler) throw new MethodNotAllowedError(Object.keys(handlers));
    // wait keeps rejections observed in the same tick (no spurious unhandled-rejection noise).
    return await handler(toHandlerContext(c as PagesContext));
  };
}

export const notFoundRoute: PagesFunction<Env> = () => {
  throw new NotFoundError();
};
