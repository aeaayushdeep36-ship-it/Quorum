import type { Env } from '../server/env';
import { handleApiRequest } from '../server/middleware';
import { toHandlerContext } from '../server/pages';

export const onRequest: PagesFunction<Env> = (c) => {
  if (!new URL(c.request.url).pathname.startsWith('/api/')) return c.next();
  return handleApiRequest(toHandlerContext(c as never), () => c.next());
};
