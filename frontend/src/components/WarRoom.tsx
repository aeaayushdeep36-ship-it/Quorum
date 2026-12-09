import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  FastForward,
  GitBranch,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AGENTS } from '../config/themes';
import { formatMinutes } from '../shared/time';
import type {
  AgentId,
  EventPlan,
  Issue,
  TaskNode,
  TaskType,
  WarRoomEvent,
} from '../shared/types';
import { formatInr } from '../utils/ics';

export type NodePhase = 'queued' | 'running' | 'flagged' | 'revising' | 'verified';

export interface WarRoomState {
  isStreaming: boolean;
  currentRound: number;
  activeAgent: AgentId | null;
  statusLabel: string;
  events: WarRoomEvent[];
  taskGraph: TaskNode[];
  nodeStatuses: Record<TaskType, NodePhase>;
  liveBudget: EventPlan['budget'] | null;
  liveSchedule: EventPlan['schedule'] | null;
  liveChecklist: EventPlan['checklist'] | null;
  flashedPanels: Partial<Record<TaskType, boolean>>;
  /** True for real model runs, which cannot be sped up or skipped. */
  isLive?: boolean;
}

interface WarRoomProps {
  state: WarRoomState;
  fastMode: boolean;
  onToggleFastMode: () => void;
  onSkipToFinal: () => void;
}

function IssueRow({ issue }: { issue: Issue }) {
  const isCritical = issue.severity === 'critical';
  const isWarning = issue.severity === 'warning';
  const styles = isCritical
    ? {
        bg: 'var(--status-critical-bg)',
        border: 'var(--status-critical-border)',
        ink: 'var(--status-critical-ink)',
        label: 'Critical',
      }
    : isWarning
      ? {
          bg: 'var(--status-warning-bg)',
          border: 'var(--status-warning-border)',
          ink: 'var(--status-warning-ink)',
          label: 'Warning',
        }
      : {
          bg: 'var(--status-info-bg)',
          border: 'var(--status-info-border)',
          ink: 'var(--status-info-ink)',
          label: 'Suggestion',
        };

  return (
    <div
      className="mt-2.5 rounded-xl border px-3.5 py-2.5 text-xs"
      style={{
        backgroundColor: styles.bg,
        borderColor: styles.border,
        color: styles.ink,
      }}
    >
      <div className="flex items-center gap-1.5 font-semibold">
        {isCritical ? (
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {styles.label} · {issue.title}
        </span>
      </div>
      <p className="mt-1 opacity-90">{issue.detail}</p>
    </div>
  );
}

function getNodeVisual(phase: NodePhase): {
  label: string;
  bg: string;
  border: string;
  ink: string;
} {
  switch (phase) {
    case 'running':
      return {
        label: 'Building',
        bg: 'var(--agent-workhorse-bg)',
        border: 'var(--agent-workhorse-solid)',
        ink: 'var(--agent-workhorse-ink)',
      };
    case 'flagged':
      return {
        label: 'Flagged',
        bg: 'var(--status-critical-bg)',
        border: 'var(--status-critical-border)',
        ink: 'var(--status-critical-ink)',
      };
    case 'revising':
      return {
        label: 'Revising',
        bg: 'var(--status-warning-bg)',
        border: 'var(--status-warning-border)',
        ink: 'var(--status-warning-ink)',
      };
    case 'verified':
      return {
        label: 'Verified',
        bg: 'var(--status-resolved-bg)',
        border: 'var(--status-resolved-border)',
        ink: 'var(--status-resolved-ink)',
      };
    default:
      return {
        label: 'Queued',
        bg: 'var(--surface-subtle)',
        border: 'var(--border)',
        ink: 'var(--muted)',
      };
  }
}

export function WarRoom({
  state,
  fastMode,
  onToggleFastMode,
  onSkipToFinal,
}: WarRoomProps) {
  return (
    <section
      id="war-room"
      className="border-b border-[var(--border)] py-16 sm:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)]">
          {/* War Room Header Bar */}
          <div className="flex flex-col justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-6 py-5 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold tracking-wide text-[var(--primary)]">
                Step 3 of 3 · Live Collaboration War Room
              </p>
              <h2 className="font-display mt-1 truncate text-xl font-semibold text-[var(--ink)] sm:text-2xl">
                {state.statusLabel}
              </h2>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              {/* Round Progress Stepper */}
              <div
                aria-label="Audit round progress"
                className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1"
              >
                {[1, 2, 3].map((round) => {
                  const active = state.currentRound === round;
                  const done = state.currentRound > round;
                  return (
                    <span
                      key={round}
                      className="font-mono-num rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors"
                      style={{
                        backgroundColor: active
                          ? 'var(--primary)'
                          : done
                            ? 'var(--status-resolved-bg)'
                            : 'transparent',
                        color: active
                          ? 'var(--primary-fg)'
                          : done
                            ? 'var(--status-resolved-ink)'
                            : 'var(--muted)',
                      }}
                    >
                      R{round}
                    </span>
                  );
                })}
              </div>

              {state.isStreaming && !state.isLive && (
                <>
                  <button
                    type="button"
                    onClick={onToggleFastMode}
                    className="cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] hover:border-[var(--primary)]"
                  >
                    {fastMode ? 'Speed: 2x' : 'Speed: 1x'}
                  </button>
                  <button
                    type="button"
                    onClick={onSkipToFinal}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--muted)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--ink)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                  >
                    <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Skip to Final Plan</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Clay Trio Studio Deck */}
          <div className="dot-paper grid grid-cols-1 gap-4 border-b border-[var(--border)] bg-[var(--canvas)] px-6 py-6 sm:grid-cols-3">
            {AGENTS.map((agent) => {
              const isSpeaking =
                state.activeAgent === agent.id ||
                (state.activeAgent === 'validator' &&
                  agent.id === 'devils_advocate');
              const isDimmed = Boolean(state.activeAgent) && !isSpeaking;
              return (
                <div
                  key={agent.id}
                  className="flex items-center gap-4 rounded-2xl border px-4 py-3.5 transition-all duration-300"
                  style={{
                    backgroundColor: isSpeaking ? agent.bgVar : 'var(--surface)',
                    borderColor: isSpeaking ? agent.solidVar : 'var(--border)',
                    opacity: isDimmed ? 0.52 : 1,
                  }}
                >
                  <img
                    src={agent.image}
                    alt={agent.name}
                    referrerPolicy="no-referrer"
                    className={`h-16 w-16 shrink-0 select-none object-contain mix-blend-multiply sm:h-20 sm:w-20 ${
                      isSpeaking ? 'clay-speaking' : ''
                    }`}
                  />
                  <div className="min-w-0">
                    <p
                      className="text-sm font-semibold whitespace-nowrap"
                      style={{ color: isSpeaking ? agent.inkVar : 'var(--ink)' }}
                    >
                      {agent.name}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">
                      {isSpeaking
                        ? state.activeAgent === 'validator'
                          ? 'Running deterministic checks…'
                          : 'Active in War Room…'
                        : 'Standing by'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mastermind Dependency Task Graph (Wave 1 -> Wave 2) */}
          {state.taskGraph.length > 0 && (
            <div className="border-b border-[var(--border)] bg-[var(--surface)] px-6 py-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                  <GitBranch className="h-3.5 w-3.5 text-[var(--agent-mastermind-solid)]" aria-hidden="true" />
                  <span>Mastermind Task Dependency Graph</span>
                </div>
                <span className="text-xs text-[var(--muted)]">
                  Wave 1 runs in parallel → Wave 2 inherits verified outputs
                </span>
              </div>

              <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-[1fr_1fr_auto_1fr]">
                {state.taskGraph.map((node, idx) => {
                  const visual = getNodeVisual(state.nodeStatuses[node.type]);
                  return (
                    <div key={node.id} className="contents">
                      {idx === 2 && (
                        <div
                          aria-hidden="true"
                          className="hidden items-center justify-center px-1 text-sm font-semibold text-[var(--muted)] md:flex"
                        >
                          →
                        </div>
                      )}
                      <div
                        className="rounded-xl border px-4 py-3 transition-colors duration-300"
                        style={{
                          backgroundColor: visual.bg,
                          borderColor: visual.border,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono-num font-semibold text-[var(--muted)]">
                            Wave {node.wave}
                          </span>
                          <span
                            className="font-semibold"
                            style={{ color: visual.ink }}
                          >
                            {visual.label}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[var(--ink)]">
                          {node.title}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--muted)]">
                          {node.dependsOn.length === 0
                            ? 'No prerequisites · Parallel Wave 1'
                            : `Depends on ${node.dependsOn.join(' & ')}`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Split Body: Live Audit Feed + Live Hydrating Workspace */}
          <div className="grid grid-cols-1 divide-y divide-[var(--border)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Left: Agent & Audit Stream */}
            <div
              className="p-6 lg:col-span-6"
              aria-live="polite"
              aria-label="Live agent and audit feed"
            >
              <h3 className="text-xs font-semibold tracking-wide text-[var(--muted)]">
                Live Agent &amp; Audit Feed
              </h3>

              <div className="mt-4 space-y-3">
                {state.events.map((ev) => {
                  if (ev.type === 'agent_start' || ev.type === 'task_result') {
                    return null;
                  }

                  if (ev.type === 'agent_message') {
                    return (
                      <motion.div
                        key={ev.seq}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25 }}
                        className="rounded-2xl border p-4 text-sm"
                        style={{
                          backgroundColor: 'var(--agent-mastermind-bg)',
                          borderColor: 'var(--agent-mastermind-border)',
                          color: 'var(--agent-mastermind-ink)',
                        }}
                      >
                        <div className="text-xs font-semibold">
                          Mastermind · Round {ev.round}
                        </div>
                        <p className="mt-1.5 leading-relaxed">{ev.text}</p>
                      </motion.div>
                    );
                  }

                  if (ev.type === 'validators') {
                    const count = ev.issues?.length ?? 0;
                    const clean = count === 0;
                    return (
                      <motion.div
                        key={ev.seq}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25 }}
                        className="rounded-2xl border p-4 text-sm"
                        style={{
                          backgroundColor: clean
                            ? 'var(--status-resolved-bg)'
                            : 'var(--surface-subtle)',
                          borderColor: clean
                            ? 'var(--status-resolved-border)'
                            : 'var(--border)',
                          color: clean
                            ? 'var(--status-resolved-ink)'
                            : 'var(--ink)',
                        }}
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          {clean ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Code2 className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>
                            Layer 1 Deterministic Code Check · Round {ev.round}
                          </span>
                        </div>
                        <p className="mt-1 text-xs opacity-90">{ev.label}</p>
                        {ev.issues?.map((issue) => (
                          <IssueRow key={issue.issueId} issue={issue} />
                        ))}
                      </motion.div>
                    );
                  }

                  if (ev.type === 'review') {
                    return (
                      <motion.div
                        key={ev.seq}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25 }}
                        className="rounded-2xl border p-4 text-sm"
                        style={{
                          backgroundColor: 'var(--agent-critic-bg)',
                          borderColor: 'var(--agent-critic-border)',
                          color: 'var(--agent-critic-ink)',
                        }}
                      >
                        <div className="text-xs font-semibold">
                          Devil&apos;s Advocate AI Review · Round {ev.round} ·{' '}
                          {ev.verdict === 'fail' ? 'Revision Requested' : 'Pass'}
                        </div>
                        <p className="mt-1 text-xs opacity-90">{ev.text}</p>
                        {ev.issues?.map((issue) => (
                          <IssueRow key={issue.issueId} issue={issue} />
                        ))}
                      </motion.div>
                    );
                  }

                  if (ev.type === 'revised') {
                    return (
                      <motion.div
                        key={ev.seq}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25 }}
                        className="rounded-2xl border p-4 text-sm"
                        style={{
                          backgroundColor: 'var(--status-resolved-bg)',
                          borderColor: 'var(--status-resolved-border)',
                          color: 'var(--status-resolved-ink)',
                        }}
                      >
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            Workhorse Fixed {ev.resolvedIssueIds?.length ?? 0}{' '}
                            Issues in Round {ev.round}
                          </span>
                        </div>
                        <p className="mt-1.5 leading-relaxed">{ev.text}</p>
                      </motion.div>
                    );
                  }

                  if (ev.type === 'final') {
                    return (
                      <motion.div
                        key={ev.seq}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25 }}
                        className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-xs font-semibold text-[var(--ink)]"
                      >
                        <CheckCircle2
                          className="h-4 w-4 text-[var(--status-resolved-ink)]"
                          aria-hidden="true"
                        />
                        <span>{ev.label}</span>
                      </motion.div>
                    );
                  }

                  return null;
                })}
              </div>
            </div>

            {/* Right: Live Hydrating Workspace Panels */}
            <div className="p-6 lg:col-span-6">
              <h3 className="text-xs font-semibold tracking-wide text-[var(--muted)]">
                Live Draft Workspace
              </h3>

              <div className="mt-4 space-y-4">
                {/* Live Budget Panel */}
                <div
                  className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 ${
                    state.flashedPanels.budget_split ? 'flash-resolved' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[var(--ink)]">Budget Split</span>
                    <span className="font-mono-num text-[var(--ink)]">
                      {state.liveBudget
                        ? formatInr(state.liveBudget.totalAllocatedInr)
                        : 'Pending Wave 1'}
                    </span>
                  </div>
                  {state.liveBudget ? (
                    <div className="mt-3 space-y-1.5">
                      {state.liveBudget.items.map((item) => (
                        <div
                          key={item.category}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-[var(--muted)]">
                            {item.category}
                          </span>
                          <span className="font-mono-num shrink-0 font-semibold text-[var(--ink)]">
                            {formatInr(item.amountInr)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      Waiting for Workhorse Wave 1 output…
                    </p>
                  )}
                </div>

                {/* Live Schedule Panel */}
                <div
                  className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 ${
                    state.flashedPanels.schedule ? 'flash-resolved' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[var(--ink)]">Run Sheet</span>
                    <span className="font-mono-num text-[var(--muted)]">
                      {state.liveSchedule
                        ? `${state.liveSchedule.length} venue blocks`
                        : 'Pending Wave 1'}
                    </span>
                  </div>
                  {state.liveSchedule ? (
                    <div className="mt-3 space-y-1.5">
                      {state.liveSchedule.slice(0, 4).map((slot) => (
                        <div
                          key={slot.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-[var(--ink)]">
                            {slot.title}
                          </span>
                          <span className="font-mono-num shrink-0 text-[var(--muted)]">
                            {formatMinutes(slot.startMin, slot.dayOffset)} –{' '}
                            {formatMinutes(slot.endMin, slot.dayOffset)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      Waiting for Workhorse Wave 1 output…
                    </p>
                  )}
                </div>

                {/* Live Checklist Panel */}
                <div
                  className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 ${
                    state.flashedPanels.checklist ? 'flash-resolved' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[var(--ink)]">
                      Backward-Planned Checklist
                    </span>
                    <span className="font-mono-num text-[var(--muted)]">
                      {state.liveChecklist
                        ? `${state.liveChecklist.length} tasks`
                        : 'Pending Wave 2'}
                    </span>
                  </div>
                  {state.liveChecklist ? (
                    <div className="mt-3 space-y-1.5">
                      {state.liveChecklist.slice(0, 4).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-[var(--muted)]">
                            {item.title}
                          </span>
                          <span className="font-mono-num shrink-0 text-[var(--muted)]">
                            Due {item.dueDate}
                          </span>
                        </div>
                      ))}
                      {state.liveChecklist.length > 4 && (
                        <p className="pt-1 text-xs text-[var(--muted)]">
                          +{state.liveChecklist.length - 4} more operational
                          deliverables
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      Waiting for Wave 1 outputs before anchoring deadlines…
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
