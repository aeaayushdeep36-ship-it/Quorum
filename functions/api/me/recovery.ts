import { pagesRoute } from '../../../server/pages';
import { ROUTES } from '../../../server/routes';

export const onRequest = pagesRoute(ROUTES['/api/me/recovery'] ?? {});
