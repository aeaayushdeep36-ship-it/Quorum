import type { HandlerContext } from './env';
import {
  handleDeleteMe,
  handleGetMe,
  handleIssueRecovery,
  handlePatchMe,
  handleRecover,
  handleSignout,
  handleUsernameCheck,
} from './handlers/account';
import { handlePlan, handleReplan, type PlanHandlerOptions } from './handlers/planRun';
import {
  handleDeletePlan,
  handleGetPlan,
  handleHealth,
  handleMyPlans,
  handlePatchPlan,
} from './handlers/plans';

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
export type RouteHandler = (ctx: HandlerContext) => Response | Promise<Response>;
export type RouteHandlers = Partial<Record<Method, RouteHandler>>;

/** Route table keyed by path pattern. Options allow tests to inject a fake model and clock. */
export function createRoutes(options: PlanHandlerOptions = {}): Record<string, RouteHandlers> {
  const clock = options.now;
  const now = (): Date => (clock ? clock() : new Date());
  return {
    '/api/plan': { POST: (c) => handlePlan(c, options) },
    '/api/replan': { POST: (c) => handleReplan(c, options) },
    '/api/me': {
      GET: (c) => handleGetMe(c),
      PATCH: (c) => handlePatchMe(c, now()),
      DELETE: (c) => handleDeleteMe(c),
    },
    '/api/me/recovery': { POST: (c) => handleIssueRecovery(c, now()) },
    '/api/me/signout': { POST: (c) => handleSignout(c) },
    '/api/recover': { POST: (c) => handleRecover(c, now()) },
    '/api/username-check': { GET: (c) => handleUsernameCheck(c, now()) },
    '/api/my-plans': { GET: (c) => handleMyPlans(c) },
    '/api/plans/:id': {
      GET: (c) => handleGetPlan(c, now()),
      PATCH: (c) => handlePatchPlan(c, now()),
      DELETE: (c) => handleDeletePlan(c),
    },
    '/api/health': { GET: (c) => handleHealth(c, now()) },
  };
}

export const ROUTES = createRoutes();

/** Matches a request path against the table. Returns handlers plus extracted `:id` params. */
export function matchRoute(
  routes: Record<string, RouteHandlers>,
  pathname: string,
): { handlers: RouteHandlers; params: Record<string, string> } | null {
  const exact = routes[pathname];
  if (exact) return { handlers: exact, params: {} };
  const m = /^\/api\/plans\/([^/]+)$/.exec(pathname);
  const planRoute = routes['/api/plans/:id'];
  if (m && planRoute)
    return { handlers: planRoute, params: { id: decodeURIComponent(m[1] ?? '') } };
  return null;
}
