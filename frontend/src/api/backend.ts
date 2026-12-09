/** Typed calls to the Quorum backend (see docs/architecture §6). */
import {
  type ApiPlanResponse,
  type ApiPlanSummary,
  type ApiUser,
  adaptPlanResponse,
  adaptSummary,
  adaptUser,
} from './adapters';
import { ApiError, api } from './http';
import { loadCheckedIds } from './storageClient';
import type { SavedPlan, UserIdentity } from '../shared/types';

export async function fetchMe(): Promise<UserIdentity | null> {
  const res = await api<{ user: ApiUser | null }>('GET', '/api/me');
  return res.user ? adaptUser(res.user) : null;
}

export async function fetchMyPlans(plannedBy: string): Promise<SavedPlan[]> {
  const out: SavedPlan[] = [];
  let cursor: string | null = null;
  // Pages are 50 plans each; follow the cursor so nothing is hidden.
  for (let page = 0; page < 10; page++) {
    const res: { plans: ApiPlanSummary[]; nextCursor: string | null } = await api(
      'GET',
      `/api/my-plans${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    out.push(...res.plans.map((p) => adaptSummary(p, plannedBy)));
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  return out;
}

export async function fetchPlan(planId: string): Promise<{ plan: SavedPlan; isOwner: boolean }> {
  const res = await api<ApiPlanResponse>('GET', `/api/plans/${encodeURIComponent(planId)}`);
  return { plan: adaptPlanResponse(res, loadCheckedIds(planId)), isOwner: res.isOwner };
}

export async function setShare(planId: string, shareEnabled: boolean): Promise<boolean> {
  const res = await api<{ shareEnabled: boolean }>('PATCH', `/api/plans/${planId}`, {
    shareEnabled,
  });
  return res.shareEnabled;
}

export async function removePlan(planId: string): Promise<void> {
  await api('DELETE', `/api/plans/${planId}`);
}

export async function claimUsername(username: string): Promise<UserIdentity> {
  const res = await api<{ user: ApiUser }>('PATCH', '/api/me', { username });
  return adaptUser(res.user);
}

export async function createRecoveryLink(): Promise<string> {
  const res = await api<{ recoveryPath: string }>('POST', '/api/me/recovery');
  return `${window.location.origin}${res.recoveryPath}`;
}

export async function redeemRecovery(code: string): Promise<UserIdentity> {
  const res = await api<{ user: ApiUser }>('POST', '/api/recover', { code });
  return adaptUser(res.user);
}

export async function signOutDevice(): Promise<void> {
  await api('POST', '/api/me/signout');
}

export async function deleteAccount(confirmUsername: string): Promise<void> {
  await api('DELETE', '/api/me', { confirmUsername });
}

export { ApiError };
