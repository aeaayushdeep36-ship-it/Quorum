import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Globe,
  Lock,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { getThemeConfig } from '../config/themes';
import { formatDateHuman, formatRelativeTime } from '../shared/time';
import type { SavedPlan } from '../shared/types';
import { formatInr } from '../utils/ics';

interface YourPlansSectionProps {
  username: string;
  plans: SavedPlan[];
  activePlanId: string | null;
  onOpenPlan: (plan: SavedPlan) => void;
  onDeletePlan: (planId: string) => void;
  onStartNew: () => void;
}

export function YourPlansSection({
  username,
  plans,
  activePlanId,
  onOpenPlan,
  onDeletePlan,
  onStartNew,
}: YourPlansSectionProps) {
  return (
    <section
      id="your-plans"
      className="border-b border-[var(--border)] py-14 sm:py-16"
    >
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[var(--primary)]">
              Saved Workspace · @{username}
            </p>
            <h2 className="font-display mt-1 text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
              Your Plans
            </h2>
          </div>

          <p className="text-xs text-[var(--muted)]">
            {plans.length === 0
              ? 'Private to this browser · No login needed'
              : `${plans.length} saved plan${plans.length === 1 ? '' : 's'} · Reopen instantly without re-running agents`}
          </p>
        </div>

        {plans.length === 0 ? (
          <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-base font-semibold text-[var(--ink)]">
                No verified plans yet
              </h3>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Finished plans, Round 1 vs. Final diffs, and agent audit logs
                appear here automatically so you can return anytime.
              </p>
            </div>
            <button
              type="button"
              onClick={onStartNew}
              className="shrink-0 cursor-pointer rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--ink)] transition-transform hover:-translate-y-0.5"
            >
              Create First Plan
            </button>
          </div>
        ) : (
          <div className="mt-6 divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {plans.map((plan) => {
              const theme = getThemeConfig(plan.request.themeId);
              const isActive = activePlanId === plan.id;
              return (
                <div
                  key={plan.id}
                  className="flex flex-col justify-between gap-4 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:px-6"
                  style={{
                    backgroundColor: isActive
                      ? 'var(--surface-subtle)'
                      : 'var(--surface)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: theme.swatchPrimaryVar }}
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        onClick={() => onOpenPlan(plan)}
                        className="font-display cursor-pointer truncate text-left text-lg font-semibold text-[var(--ink)] hover:text-[var(--primary)]"
                      >
                        {plan.request.eventType}
                      </button>

                      {/* Risk indicator: icon + text (never color alone) */}
                      <span
                        className="inline-flex items-center gap-1 text-xs font-semibold"
                        style={{
                          color:
                            plan.riskLevel === 'LOW'
                              ? 'var(--status-resolved-ink)'
                              : plan.riskLevel === 'MEDIUM'
                                ? 'var(--status-warning-ink)'
                                : 'var(--status-critical-ink)',
                        }}
                      >
                        {plan.riskLevel === 'LOW' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : plan.riskLevel === 'MEDIUM' ? (
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {plan.riskLevel === 'LOW'
                          ? 'Low Risk'
                          : plan.riskLevel === 'MEDIUM'
                            ? 'Medium Risk'
                            : 'High Risk'}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
                      <span>
                        {theme.label} ·{' '}
                        <span className="tnum">
                          {formatDateHuman(plan.request.eventDate)}
                        </span>
                      </span>
                      <span className="tnum">
                        {formatInr(plan.request.budgetInr)} ·{' '}
                        {plan.request.guestCount} guests
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {plan.shareEnabled ? (
                          <>
                            <Globe className="h-3 w-3" aria-hidden="true" />
                            Shared
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            Private
                          </>
                        )}
                        <span className="ml-1">
                          · {formatRelativeTime(plan.createdAt)}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPlan(plan)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--muted)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    >
                      <span>Open Plan</span>
                      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeletePlan(plan.id)}
                      aria-label={`Delete plan ${plan.request.eventType}`}
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--status-critical-border)] hover:bg-[var(--status-critical-bg)] hover:text-[var(--status-critical-ink)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
