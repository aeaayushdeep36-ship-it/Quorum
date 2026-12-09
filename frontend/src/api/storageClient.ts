/**
 * Device-local storage. Real plans and identity live on the server; this file only keeps:
 *  - a provisional @handle shown before the server has created the user (first live run),
 *  - recorded Demo Replay plans, which are never sent to the server,
 *  - the ticked checklist items per plan (a personal progress marker).
 */
import type { SavedPlan, UserIdentity } from '../shared/types';
import { generateAutoHandle } from '../shared/usernames';

const KEYS = {
  provisional: 'quorum_provisional_v2',
  demoPlans: 'quorum_demo_plans_v2',
  checked: 'quorum_checked_v2',
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota exceeded or private browsing: the feature degrades to in-memory only.
  }
}

export function loadProvisionalIdentity(): UserIdentity {
  const existing = read<UserIdentity | null>(KEYS.provisional, null);
  if (existing?.username) return existing;
  const fresh: UserIdentity = {
    id: 'provisional',
    username: generateAutoHandle(),
    isAutoUsername: true,
    usernameChangedAt: null,
    createdAt: new Date().toISOString(),
  };
  write(KEYS.provisional, fresh);
  return fresh;
}

export function resetProvisionalIdentity(): UserIdentity {
  try {
    window.localStorage.removeItem(KEYS.provisional);
  } catch {
    // ignore
  }
  return loadProvisionalIdentity();
}

export function loadDemoPlans(): SavedPlan[] {
  const plans = read<SavedPlan[]>(KEYS.demoPlans, []);
  return Array.isArray(plans) ? plans : [];
}

export function saveDemoPlan(plan: SavedPlan): SavedPlan[] {
  const next = [plan, ...loadDemoPlans().filter((p) => p.id !== plan.id)].slice(0, 20);
  write(KEYS.demoPlans, next);
  return next;
}

export function updateDemoPlan(
  planId: string,
  updater: (plan: SavedPlan) => SavedPlan,
): SavedPlan[] {
  const next = loadDemoPlans().map((p) => (p.id === planId ? updater(p) : p));
  write(KEYS.demoPlans, next);
  return next;
}

export function deleteDemoPlan(planId: string): SavedPlan[] {
  const next = loadDemoPlans().filter((p) => p.id !== planId);
  write(KEYS.demoPlans, next);
  return next;
}

export function clearAllLocalData(): void {
  try {
    for (const key of Object.values(KEYS)) window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function loadCheckedIds(planId: string): string[] {
  const map = read<Record<string, string[]>>(KEYS.checked, {});
  return Array.isArray(map[planId]) ? (map[planId] as string[]) : [];
}

export function saveCheckedIds(planId: string, ids: string[]): void {
  const map = read<Record<string, string[]>>(KEYS.checked, {});
  map[planId] = ids;
  write(KEYS.checked, map);
}

export function forgetCheckedIds(planId: string): void {
  const map = read<Record<string, string[]>>(KEYS.checked, {});
  delete map[planId];
  write(KEYS.checked, map);
}
