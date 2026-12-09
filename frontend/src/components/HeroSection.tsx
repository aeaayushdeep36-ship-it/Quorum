import { ArrowDown, ArrowRight, Play } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { AGENTS, type AgentMeta } from '../config/themes';

interface HeroSectionProps {
  username: string;
  hasSavedPlans: boolean;
  onStartPlanning: () => void;
  onRunQuickDemo: () => void;
}

export function HeroSection({
  username,
  hasSavedPlans,
  onStartPlanning,
  onRunQuickDemo,
}: HeroSectionProps) {
  const [focusedAgent, setFocusedAgent] = useState<AgentMeta>(AGENTS[0]);

  return (
    <section className="relative border-b border-[var(--border)] pt-12 pb-16 sm:pt-16 sm:pb-24">
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 items-stretch gap-12 px-5 sm:px-8 lg:grid-cols-12 lg:gap-10">
        {/* Left column: Editorial proposition & single dominant CTA */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col justify-center lg:col-span-6"
        >
          <p className="text-xs font-medium tracking-wide text-[var(--muted)]">
            {hasSavedPlans ? `Welcome back, @${username}` : `Session @${username}`}
            <span className="mx-2" aria-hidden="true">
              ·
            </span>
            <span>Three-Agent Verified Event Planning</span>
          </p>

          <h1
            className="font-display mt-4 text-[var(--ink)] font-semibold tracking-tight"
            style={{
              fontSize: 'clamp(2.5rem, 4.6vw, 4.1rem)',
              lineHeight: 1.06,
              textWrap: 'balance',
            }}
          >
            Three minds.{' '}
            <em className="font-medium italic text-[var(--primary)] transition-colors duration-500">
              One bulletproof
            </em>{' '}
            event plan.
          </h1>

          <p className="mt-6 max-w-[52ch] text-base leading-relaxed text-[var(--muted)] sm:text-[17px]">
            Single-prompt plans quietly overflow budgets, double-book stages, and
            miss vendor lead times. Quorum pairs a{' '}
            <strong className="font-semibold text-[var(--ink)]">Mastermind</strong>{' '}
            architect, a parallel{' '}
            <strong className="font-semibold text-[var(--ink)]">Workhorse</strong>{' '}
            builder, and a relentless{' '}
            <strong className="font-semibold text-[var(--ink)]">
              Devil&apos;s Advocate
            </strong>{' '}
            so you watch every flaw get caught and repaired live.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onStartPlanning}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl bg-[var(--primary)] px-6 py-3.5 text-sm font-semibold whitespace-nowrap text-[var(--primary-fg)] transition-transform duration-150 hover:-translate-y-0.5"
            >
              <span>Choose Event Theme</span>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onRunQuickDemo}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-5 py-3.5 text-sm font-semibold whitespace-nowrap text-[var(--ink)] transition-transform duration-150 hover:-translate-y-0.5"
            >
              <Play className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              <span>Watch Live Audit Demo</span>
            </button>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border)] pt-6 text-xs text-[var(--muted)]">
            <span className="tnum">11 deterministic code checks</span>
            <span aria-hidden="true">·</span>
            <span className="tnum">Up to 3 revision rounds</span>
            <span aria-hidden="true">·</span>
            <span>Private by default · No login required</span>
          </div>
        </motion.div>

        {/* Right column: Interactive Tactile Clay Studio Stage */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col justify-between rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 lg:col-span-6"
        >
          <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
                The Planning Trio
              </h2>
              <p className="text-xs text-[var(--muted)]">
                Select any agent to inspect their role in the audit loop
              </p>
            </div>
            <span className="font-mono-num text-xs font-medium text-[var(--muted)]">
              0{AGENTS.findIndex((a) => a.id === focusedAgent.id) + 1} / 03
            </span>
          </div>

          {/* Interactive drafting mat with the 3 polymer-clay figurines */}
          <div className="drafting-paper relative my-6 grid grid-cols-3 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--canvas)] px-3 py-6 sm:gap-4 sm:px-5 sm:py-8">
            {AGENTS.map((agent, index) => {
              const isSelected = focusedAgent.id === agent.id;
              const floatClass =
                index === 0
                  ? 'clay-breath-1'
                  : index === 1
                    ? 'clay-breath-2'
                    : 'clay-breath-3';
              return (
                <motion.button
                  key={agent.id}
                  type="button"
                  onClick={() => setFocusedAgent(agent)}
                  onMouseEnter={() => setFocusedAgent(agent)}
                  whileHover={{ y: -6 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                  aria-pressed={isSelected}
                  className="group relative flex cursor-pointer flex-col items-center rounded-2xl border px-2 py-4 text-center transition-colors duration-200 sm:px-3"
                  style={{
                    backgroundColor: isSelected ? agent.bgVar : 'var(--surface)',
                    borderColor: isSelected ? agent.solidVar : 'var(--border)',
                  }}
                >
                  <div className="relative flex h-28 w-28 items-center justify-center sm:h-36 sm:w-36">
                    <img
                      src={agent.image}
                      alt={`${agent.name} clay figurine`}
                      referrerPolicy="no-referrer"
                      className={`h-full w-full select-none object-contain mix-blend-multiply transition-transform duration-300 ${
                        isSelected ? 'scale-105' : floatClass
                      }`}
                    />
                  </div>

                  {/* Soft studio contact shadow grounded directly under clay feet */}
                  <div
                    aria-hidden="true"
                    className="-mt-3 h-2 w-14 rounded-full opacity-15 blur-[3px]"
                    style={{ backgroundColor: 'var(--ink)' }}
                  />

                  <span
                    className="mt-3.5 text-sm font-semibold whitespace-nowrap"
                    style={{ color: isSelected ? agent.inkVar : 'var(--ink)' }}
                  >
                    {agent.name}
                  </span>
                  <span className="mt-0.5 text-[11px] text-[var(--muted)]">
                    {agent.role}
                  </span>
                </motion.button>
              );
            })}
          </div>

          {/* Focused Agent Inspector Bar (smooth crossfade) */}
          <div className="min-h-[92px] border-t border-[var(--border)] pt-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={focusedAgent.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span style={{ color: focusedAgent.inkVar }}>
                      {focusedAgent.name}
                    </span>
                    <span className="text-[var(--muted)]" aria-hidden="true">
                      /
                    </span>
                    <span className="text-[var(--muted)]">{focusedAgent.role}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink)]">
                    {focusedAgent.processDetail}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onStartPlanning}
                  className="mt-2 inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold whitespace-nowrap text-[var(--primary)] hover:underline sm:mt-0"
                >
                  <span>Start brief</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </div>

      {/* Claim-to-Proof Process Strip (3 numbered editorial steps, zero nested card clutter) */}
      <div
        id="how-it-works"
        className="mx-auto mt-16 max-w-[1200px] border-t border-[var(--border)] px-5 pt-12 sm:px-8"
      >
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
          <div className="space-y-2">
            <span
              className="font-mono-num text-xs font-semibold"
              style={{ color: 'var(--agent-mastermind-ink)' }}
            >
              01. Mastermind
            </span>
            <h3 className="font-display text-xl font-semibold text-[var(--ink)]">
              Dependency-Aware Task Graph
            </h3>
            <p className="text-sm leading-relaxed text-[var(--muted)]">
              Maps your theme&apos;s logistics into Wave 1 (Budget + Run Sheet)
              and Wave 2 (Backward-Planned Checklist) before Workhorse drafts a
              single line.
            </p>
          </div>

          <div className="space-y-2">
            <span
              className="font-mono-num text-xs font-semibold"
              style={{ color: 'var(--agent-workhorse-ink)' }}
            >
              02. Workhorse
            </span>
            <h3 className="font-display text-xl font-semibold text-[var(--ink)]">
              Parallel Waves &amp; Targeted Fixes
            </h3>
            <p className="text-sm leading-relaxed text-[var(--muted)]">
              Produces structured INR budgets, slot schedules, and dated tasks in
              parallel—then revises only failing tasks and their dependents.
            </p>
          </div>

          <div className="space-y-2">
            <span
              className="font-mono-num text-xs font-semibold"
              style={{ color: 'var(--agent-critic-ink)' }}
            >
              03. Devil&apos;s Advocate
            </span>
            <h3 className="font-display text-xl font-semibold text-[var(--ink)]">
              Code Checks + Domain Risk Audit
            </h3>
            <p className="text-sm leading-relaxed text-[var(--muted)]">
              Zero-hallucination code checks verify sums, overlaps, and IST
              deadlines while the critic hunts for missing NOCs, power, and
              weather backups.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
