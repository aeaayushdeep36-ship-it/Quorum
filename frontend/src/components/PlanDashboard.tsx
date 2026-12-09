import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  GitBranch,
  Globe,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { addDays, formatDateHuman, formatMinutes } from '../shared/time';
import type { PlanRequest, SavedPlan } from '../shared/types';
import { buildIcsCalendar, formatInr } from '../utils/ics';
import { BudgetDonutPanel } from './BudgetDonutPanel';

type DashboardTab = 'budget' | 'schedule' | 'checklist' | 'diff' | 'log';
type PriorityFilter = 'all' | 'high' | 'medium' | 'low';

interface PlanDashboardProps {
  plan: SavedPlan;
  onToggleShare: (planId: string) => void;
  onToggleChecklistItem: (planId: string, itemId: string) => void;
  onReplan: (
    parentPlan: SavedPlan,
    nextRequest: PlanRequest,
    deltaSummary: string,
  ) => void;
  onDeletePlan: (planId: string) => void;
  /** Shared-link visitors who do not own the plan: read-only, no way out of preview. */
  viewOnly?: boolean;
}

export function PlanDashboard({
  plan,
  onToggleShare,
  onToggleChecklistItem,
  onReplan,
  onDeletePlan,
  viewOnly,
}: PlanDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('budget');
  const [replanOpen, setReplanOpen] = useState(false);
  const [previewMode, setViewerMode] = useState(false);
  const viewerMode = Boolean(viewOnly) || previewMode;
  const [copiedShare, setCopiedShare] = useState(false);
  const [checklistSearch, setChecklistSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');

  const checkedSet = useMemo(
    () => new Set(plan.checkedChecklistIds ?? []),
    [plan.checkedChecklistIds],
  );

  const filteredChecklist = useMemo(() => {
    const q = checklistSearch.trim().toLowerCase();
    return plan.finalPlan.checklist.filter((item) => {
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [plan.finalPlan.checklist, checklistSearch, priorityFilter]);

  const completedCount = plan.finalPlan.checklist.filter((c) =>
    checkedSet.has(c.id),
  ).length;

  const shareUrl = `${window.location.origin}/plan/${plan.id}`;

  const handleDownloadIcs = () => {
    const ics = buildIcsCalendar(plan.id, plan.request, plan.finalPlan);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quorum-${plan.request.eventDate}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setCopiedShare(false);
    }
  };

  const triggerReplanPreset = (kind: 'budget_down' | 'guests_up' | 'date_plus7') => {
    const nextReq: PlanRequest = { ...plan.request };
    let deltaSummary = '';

    if (kind === 'budget_down') {
      const nextBudget = Math.max(1000, Math.round(plan.request.budgetInr * 0.8));
      nextReq.budgetInr = nextBudget;
      deltaSummary = `Budget −20% (${formatInr(plan.request.budgetInr)} → ${formatInr(nextBudget)})`;
    } else if (kind === 'guests_up') {
      const nextGuests = Math.min(10000, plan.request.guestCount + 50);
      nextReq.guestCount = nextGuests;
      deltaSummary = `Guests +50 (${plan.request.guestCount} → ${nextGuests})`;
    } else {
      const nextDate = addDays(plan.request.eventDate, 7);
      nextReq.eventDate = nextDate;
      deltaSummary = `Date +7 days (${plan.request.eventDate} → ${nextDate})`;
    }

    setReplanOpen(false);
    onReplan(plan, nextReq, deltaSummary);
  };

  const diffRows = useMemo(() => {
    const draftMap = new Map(
      plan.draftPlan.budget.items.map((i) => [i.category, i.amountInr]),
    );
    const finalMap = new Map(
      plan.finalPlan.budget.items.map((i) => [i.category, i.amountInr]),
    );
    const categories = Array.from(
      new Set([...draftMap.keys(), ...finalMap.keys()]),
    );
    return categories.map((category) => {
      const draftAmt = draftMap.get(category) ?? null;
      const finalAmt = finalMap.get(category) ?? null;
      const delta = (finalAmt ?? 0) - (draftAmt ?? 0);
      return { category, draftAmt, finalAmt, delta };
    });
  }, [plan.draftPlan.budget.items, plan.finalPlan.budget.items]);

  const addedChecklistItems = useMemo(() => {
    const draftTitles = new Set(
      plan.draftPlan.checklist.map((c) => c.title.toLowerCase()),
    );
    return plan.finalPlan.checklist.filter(
      (c) => !draftTitles.has(c.title.toLowerCase()),
    );
  }, [plan.draftPlan.checklist, plan.finalPlan.checklist]);

  const riskBadgeStyle =
    plan.riskLevel === 'LOW'
      ? {
          bg: 'var(--status-resolved-bg)',
          border: 'var(--status-resolved-border)',
          ink: 'var(--status-resolved-ink)',
          label: 'Low Risk · Verified',
        }
      : plan.riskLevel === 'MEDIUM'
        ? {
            bg: 'var(--status-warning-bg)',
            border: 'var(--status-warning-border)',
            ink: 'var(--status-warning-ink)',
            label: 'Medium Risk · Advisory',
          }
        : {
            bg: 'var(--status-critical-bg)',
            border: 'var(--status-critical-border)',
            ink: 'var(--status-critical-ink)',
            label: 'High Risk · Review Needed',
          };

  // Visual Schedule timeline bounds
  const scheduleBounds = useMemo(() => {
    if (plan.finalPlan.schedule.length === 0) return { min: 480, max: 1200 };
    const absStarts = plan.finalPlan.schedule.map(
      (s) => (s.dayOffset ?? 0) * 1440 + s.startMin,
    );
    const absEnds = plan.finalPlan.schedule.map(
      (s) => (s.dayOffset ?? 0) * 1440 + s.endMin,
    );
    return {
      min: Math.min(...absStarts),
      max: Math.max(...absEnds),
    };
  }, [plan.finalPlan.schedule]);

  return (
    <section id="final-dashboard" className="py-16 sm:py-24">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        {/* Optional Shared Read-Only Viewer Banner */}
        {viewerMode && (
          <div
            className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-sm"
            style={{
              backgroundColor: 'var(--status-info-bg)',
              borderColor: 'var(--status-info-border)',
              color: 'var(--status-info-ink)',
            }}
          >
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>Shared read-only preview</strong> — viewing as a
                co-organizer (Planned by @{plan.plannedBy}).
              </span>
            </div>
            {!viewOnly && (
              <button
                type="button"
                onClick={() => setViewerMode(false)}
                className="cursor-pointer rounded-lg border border-current px-3 py-1 text-xs font-semibold whitespace-nowrap"
              >
                Exit Preview
              </button>
            )}
          </div>
        )}

        <div className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)]">
          {/* Deliverable Header */}
          <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
              <div>
                {/* Status + Attribution Row */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold"
                    style={{
                      backgroundColor: riskBadgeStyle.bg,
                      borderColor: riskBadgeStyle.border,
                      color: riskBadgeStyle.ink,
                    }}
                  >
                    {plan.riskLevel === 'LOW' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : plan.riskLevel === 'MEDIUM' ? (
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{riskBadgeStyle.label}</span>
                  </span>

                  <span className="text-[var(--muted)]">
                    Planned by <strong className="text-[var(--ink)]">@{plan.plannedBy}</strong>
                  </span>
                  <span className="text-[var(--muted)]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[var(--muted)]">
                    {plan.mode === 'demo_replay' ? 'Verified Demo Replay' : 'Live Run'}
                  </span>
                </div>

                <h2
                  className="font-display mt-3 font-semibold tracking-tight text-[var(--ink)]"
                  style={{
                    fontSize: 'clamp(1.75rem, 3.2vw, 2.5rem)',
                    lineHeight: 1.12,
                  }}
                >
                  {plan.request.eventType}
                </h2>

                <p className="tnum mt-2 text-sm text-[var(--muted)]">
                  {formatDateHuman(plan.request.eventDate)}
                  <span className="mx-2" aria-hidden="true">
                    ·
                  </span>
                  Budget cap {formatInr(plan.request.budgetInr)}
                  <span className="mx-2" aria-hidden="true">
                    ·
                  </span>
                  {plan.request.guestCount} guests
                </p>

                {plan.lineage && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--primary)]">
                    <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Re-planned from &ldquo;{plan.lineage.parentEventType}&rdquo; ·{' '}
                      {plan.lineage.deltaSummary}
                    </span>
                  </p>
                )}
              </div>

              {/* Action Toolbar */}
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                >
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download .ics</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export PDF</span>
                </button>

                {!viewerMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleShare(plan.id)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors"
                      style={
                        plan.shareEnabled
                          ? {
                              backgroundColor: 'var(--status-info-bg)',
                              borderColor: 'var(--status-info-border)',
                              color: 'var(--status-info-ink)',
                            }
                          : {
                              backgroundColor: 'var(--surface)',
                              borderColor: 'var(--muted)',
                              color: 'var(--ink)',
                            }
                      }
                    >
                      {plan.shareEnabled ? (
                        <>
                          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Shared</span>
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Private</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setReplanOpen((v) => !v)}
                      aria-expanded={replanOpen}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-semibold whitespace-nowrap text-[var(--primary-fg)] transition-transform hover:-translate-y-0.5"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Re-plan</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeletePlan(plan.id)}
                      aria-label={`Delete ${plan.request.eventType}`}
                      className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--status-critical-border)] hover:bg-[var(--status-critical-bg)] hover:text-[var(--status-critical-ink)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Opt-In Share Link Drawer */}
            {plan.shareEnabled && !viewerMode && (
              <div
                className="no-print mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
                style={{
                  backgroundColor: 'var(--status-info-bg)',
                  borderColor: 'var(--status-info-border)',
                  color: 'var(--status-info-ink)',
                }}
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold">
                    Anyone with the link can view (read-only):
                  </span>{' '}
                  <span className="font-mono-num break-all opacity-90">
                    {shareUrl}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-current px-2.5 py-1.5 font-semibold whitespace-nowrap"
                  >
                    {copiedShare ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewerMode(true)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-current px-2.5 py-1.5 font-semibold whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Preview Viewer</span>
                  </button>
                </div>
              </div>
            )}

            {/* Re-plan Quick Constraints Bar */}
            <AnimatePresence>
              {replanOpen && !viewerMode && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="no-print mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--primary)] bg-[var(--surface)] px-5 py-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      Re-negotiate constraints with the trio
                    </p>
                    <p className="text-xs text-[var(--muted)]">
                      Creates a new linked revision and re-runs all validators.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => triggerReplanPreset('budget_down')}
                      className="tnum cursor-pointer rounded-lg border border-[var(--muted)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    >
                      Budget −20%
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerReplanPreset('guests_up')}
                      className="tnum cursor-pointer rounded-lg border border-[var(--muted)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    >
                      Guests +50
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerReplanPreset('date_plus7')}
                      className="tnum cursor-pointer rounded-lg border border-[var(--muted)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    >
                      Date +7 days
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Unresolved Risks Advisory Banner (only when risks remain) */}
            {plan.unresolvedRisks.length > 0 && (
              <div
                className="mt-5 rounded-2xl border p-4"
                style={{
                  backgroundColor: 'var(--status-warning-bg)',
                  borderColor: 'var(--status-warning-border)',
                  color: 'var(--status-warning-ink)',
                }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Unresolved Advisory Risk
                    {plan.unresolvedRisks.length > 1 ? 's' : ''} (Surfaced
                    Transparently)
                  </span>
                </div>
                <ul className="mt-2 space-y-1.5 text-xs">
                  {plan.unresolvedRisks.map((risk) => (
                    <li key={risk.issueId}>
                      <strong>{risk.title}:</strong> {risk.detail}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Clean 4-column Key Stats Strip (hairline divided, no nested cards) */}
            <div className="mt-6 grid grid-cols-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3.5">
                <p className="text-xs text-[var(--muted)]">Audit Rounds</p>
                <p className="font-display tnum mt-0.5 text-xl font-semibold text-[var(--ink)]">
                  {plan.stats.roundsUsed} / 3
                </p>
              </div>
              <div className="px-4 py-3.5">
                <p className="text-xs text-[var(--muted)]">Issues Caught</p>
                <p className="font-display tnum mt-0.5 text-xl font-semibold text-[var(--ink)]">
                  {plan.stats.issuesCaught}
                </p>
              </div>
              <div className="px-4 py-3.5">
                <p className="text-xs text-[var(--muted)]">Issues Fixed</p>
                <p
                  className="font-display tnum mt-0.5 text-xl font-semibold"
                  style={{ color: 'var(--status-resolved-ink)' }}
                >
                  {plan.stats.issuesFixed}
                </p>
              </div>
              <div className="px-4 py-3.5">
                <p className="text-xs text-[var(--muted)]">Per-Guest Spend</p>
                <p className="font-display tnum mt-0.5 text-xl font-semibold text-[var(--ink)]">
                  {formatInr(plan.finalPlan.budget.perGuestInr)}
                </p>
              </div>
            </div>
          </div>

          {/* Segmented Underline Tabs */}
          <div
            role="tablist"
            aria-label="Plan detail views"
            className="no-print flex gap-1 overflow-x-auto border-b border-[var(--border)] px-6 pt-2"
          >
            {(
              [
                ['budget', 'Budget Split'],
                ['schedule', `Schedule (${plan.finalPlan.schedule.length})`],
                [
                  'checklist',
                  `Checklist (${completedCount}/${plan.finalPlan.checklist.length})`,
                ],
                ['diff', 'Draft vs. Final Diff'],
                ['log', 'Agent Log'],
              ] as const
            ).map(([tabId, label]) => {
              const isActive = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tabId)}
                  className="shrink-0 cursor-pointer border-b-2 px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors"
                  style={{
                    borderBottomColor: isActive
                      ? 'var(--primary)'
                      : 'transparent',
                    color: isActive ? 'var(--primary)' : 'var(--muted)',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Active Tab Body */}
          <div className="p-6 sm:p-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'budget' && (
                  <BudgetDonutPanel
                    budget={plan.finalPlan.budget}
                    budgetCapInr={plan.request.budgetInr}
                    guestCount={plan.request.guestCount}
                  />
                )}

                {activeTab === 'schedule' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                      <span>
                        Verified zero-overlap run sheet · Asia/Kolkata (IST)
                      </span>
                      <span className="font-mono-num">
                        {formatDateHuman(plan.request.eventDate)}
                      </span>
                    </div>

                    <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                      {plan.finalPlan.schedule.map((slot, idx) => {
                        const absStart =
                          (slot.dayOffset ?? 0) * 1440 + slot.startMin;
                        const absEnd =
                          (slot.dayOffset ?? 0) * 1440 + slot.endMin;
                        const totalSpan = Math.max(
                          60,
                          scheduleBounds.max - scheduleBounds.min,
                        );
                        const leftPct =
                          ((absStart - scheduleBounds.min) / totalSpan) * 100;
                        const widthPct = Math.max(
                          8,
                          ((absEnd - absStart) / totalSpan) * 100,
                        );
                        const durationMins = slot.endMin - slot.startMin;

                        return (
                          <div
                            key={slot.id}
                            className="grid grid-cols-1 gap-3 py-4 md:grid-cols-12 md:items-center md:gap-6"
                          >
                            <div className="md:col-span-3">
                              <p className="font-mono-num text-xs font-semibold text-[var(--primary)]">
                                {formatMinutes(slot.startMin, slot.dayOffset)} –{' '}
                                {formatMinutes(slot.endMin, slot.dayOffset)}
                              </p>
                              <p className="tnum mt-0.5 text-xs text-[var(--muted)]">
                                {durationMins} min
                              </p>
                            </div>

                            <div className="md:col-span-5">
                              <h3 className="font-display text-lg font-semibold text-[var(--ink)]">
                                {slot.title}
                              </h3>
                              <p className="mt-0.5 text-xs text-[var(--muted)]">
                                {slot.location}
                                <span className="mx-1.5" aria-hidden="true">
                                  ·
                                </span>
                                Lead: {slot.owner}
                              </p>
                            </div>

                            {/* Proportional timeline bar */}
                            <div className="md:col-span-4">
                              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    marginLeft: `${Math.min(leftPct, 90)}%`,
                                    width: `${Math.min(widthPct, 100 - leftPct)}%`,
                                    backgroundColor:
                                      idx % 2 === 0
                                        ? 'var(--primary)'
                                        : 'var(--chart-3)',
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeTab === 'checklist' && (
                  <div className="space-y-5">
                    {/* Search + Priority Filter Controls */}
                    <div className="no-print flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div className="relative flex-1 sm:max-w-xs">
                        <Search
                          className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={checklistSearch}
                          onChange={(e) => setChecklistSearch(e.target.value)}
                          placeholder="Filter deliverables or category…"
                          aria-label="Filter checklist tasks"
                          className="w-full rounded-xl border border-[var(--muted)] bg-[var(--surface)] py-2 pr-3 pl-9 text-xs text-[var(--ink)]"
                        />
                      </div>

                      <div
                        role="group"
                        aria-label="Filter by priority"
                        className="flex items-center gap-1 rounded-xl bg-[var(--surface-subtle)] p-1"
                      >
                        {(['all', 'high', 'medium', 'low'] as const).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPriorityFilter(p)}
                            className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors"
                            style={{
                              backgroundColor:
                                priorityFilter === p
                                  ? 'var(--surface)'
                                  : 'transparent',
                              color:
                                priorityFilter === p
                                  ? 'var(--ink)'
                                  : 'var(--muted)',
                            }}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Completion Progress Bar */}
                    <div>
                      <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                        <span>Checklist completion</span>
                        <span className="font-mono-num font-semibold text-[var(--ink)]">
                          {completedCount} of {plan.finalPlan.checklist.length}{' '}
                          complete
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                          style={{
                            width: `${
                              plan.finalPlan.checklist.length > 0
                                ? Math.round(
                                    (completedCount /
                                      plan.finalPlan.checklist.length) *
                                      100,
                                  )
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>

                    {filteredChecklist.length === 0 ? (
                      <p className="py-6 text-center text-sm text-[var(--muted)]">
                        No checklist tasks match your current filter.
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                        {filteredChecklist.map((item) => {
                          const done = checkedSet.has(item.id);
                          return (
                            <label
                              key={item.id}
                              className="flex cursor-pointer items-start justify-between gap-4 py-3.5 transition-opacity"
                              style={{ opacity: done ? 0.55 : 1 }}
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="checkbox"
                                  checked={done}
                                  disabled={viewerMode}
                                  onChange={() =>
                                    onToggleChecklistItem(plan.id, item.id)
                                  }
                                  className="mt-1 h-4 w-4 accent-[var(--primary)]"
                                />
                                <div>
                                  <p
                                    className={`text-sm font-medium text-[var(--ink)] ${
                                      done ? 'line-through' : ''
                                    }`}
                                  >
                                    {item.title}
                                  </p>
                                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                                    {item.category}
                                    <span className="mx-1.5" aria-hidden="true">
                                      ·
                                    </span>
                                    <span className="font-mono-num">
                                      Due {formatDateHuman(item.dueDate)}
                                    </span>
                                  </p>
                                </div>
                              </div>

                              <span
                                className="shrink-0 text-xs font-semibold capitalize"
                                style={{
                                  color:
                                    item.priority === 'high'
                                      ? 'var(--status-critical-ink)'
                                      : item.priority === 'medium'
                                        ? 'var(--status-warning-ink)'
                                        : 'var(--muted)',
                                }}
                              >
                                {item.priority}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'diff' && (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-4">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--ink)]">
                          Round 1 Draft vs. Verified Final Plan
                        </h3>
                        <p className="text-xs text-[var(--muted)]">
                          Exact arithmetic and scope changes applied after
                          Devil&apos;s Advocate review
                        </p>
                      </div>
                      <div className="font-mono-num text-sm font-semibold">
                        <span style={{ color: 'var(--status-critical-ink)' }}>
                          {formatInr(plan.draftPlan.budget.totalAllocatedInr)}
                        </span>
                        <span className="mx-2 text-[var(--muted)]">→</span>
                        <span style={{ color: 'var(--status-resolved-ink)' }}>
                          {formatInr(plan.finalPlan.budget.totalAllocatedInr)}
                        </span>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-[var(--border)] text-left text-xs font-semibold text-[var(--muted)]">
                            <th className="py-3 pr-4">Budget Category</th>
                            <th className="py-3 px-3 text-right">Round 1 Draft</th>
                            <th className="py-3 px-3 text-right">
                              Verified Final
                            </th>
                            <th className="py-3 pl-3 text-right">Delta</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {diffRows.map((row) => (
                            <tr key={row.category}>
                              <td className="py-3.5 pr-4 font-medium text-[var(--ink)]">
                                {row.category}
                              </td>
                              <td className="font-mono-num py-3.5 px-3 text-right text-[var(--muted)]">
                                {row.draftAmt !== null
                                  ? formatInr(row.draftAmt)
                                  : '—'}
                              </td>
                              <td className="font-mono-num py-3.5 px-3 text-right font-semibold text-[var(--ink)]">
                                {row.finalAmt !== null
                                  ? formatInr(row.finalAmt)
                                  : '—'}
                              </td>
                              <td
                                className="font-mono-num py-3.5 pl-3 text-right font-semibold"
                                style={{
                                  color:
                                    row.draftAmt === null
                                      ? 'var(--status-resolved-ink)'
                                      : row.delta < 0
                                        ? 'var(--status-resolved-ink)'
                                        : 'var(--muted)',
                                }}
                              >
                                {row.draftAmt === null
                                  ? '+ Added'
                                  : `${row.delta > 0 ? '+' : ''}${formatInr(row.delta)}`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {addedChecklistItems.length > 0 && (
                      <div
                        className="rounded-2xl border p-5 text-sm"
                        style={{
                          backgroundColor: 'var(--status-resolved-bg)',
                          borderColor: 'var(--status-resolved-border)',
                          color: 'var(--status-resolved-ink)',
                        }}
                      >
                        <p className="font-semibold">
                          +{addedChecklistItems.length} Safety &amp; Logistics
                          Deliverables Added by Audit
                        </p>
                        <ul className="mt-2.5 list-disc space-y-1 pl-5 text-xs">
                          {addedChecklistItems.map((item) => (
                            <li key={item.id}>
                              {item.title} (Due {formatDateHuman(item.dueDate)})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'log' && (
                  <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                    {plan.events.map((ev) => (
                      <div
                        key={ev.seq}
                        className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-baseline"
                      >
                        <div className="flex items-baseline gap-3">
                          <span className="font-mono-num text-xs font-semibold text-[var(--primary)]">
                            #{String(ev.seq).padStart(2, '0')}
                          </span>
                          <div>
                            <p className="text-sm font-medium text-[var(--ink)]">
                              {ev.text ?? ev.label ?? ev.type}
                            </p>
                            {ev.issues && ev.issues.length > 0 && (
                              <p className="mt-1 text-xs text-[var(--muted)]">
                                {ev.issues.map((i) => i.title).join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="font-mono-num shrink-0 text-xs text-[var(--muted)]">
                          Round {ev.round} · {ev.agent.replace('_', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
