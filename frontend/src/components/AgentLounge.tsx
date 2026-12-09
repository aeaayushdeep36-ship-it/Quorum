import { AlertTriangle, ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AGENTS, type ThemeConfig } from '../config/themes';
import { addDays, diffDays, todayInIst, validateEventDate } from '../shared/time';
import type { PlanRequest } from '../shared/types';
import { formatInr } from '../utils/ics';

interface AgentLoungeProps {
  theme: ThemeConfig;
  initialValues?: Partial<PlanRequest>;
  isRunning: boolean;
  onSubmitPlan: (request: PlanRequest) => void;
}

interface FieldErrors {
  eventType?: string;
  eventDate?: string;
  budgetInr?: string;
  guestCount?: string;
  notes?: string;
}

export function AgentLounge({
  theme,
  initialValues,
  isRunning,
  onSubmitPlan,
}: AgentLoungeProps) {
  const todayIso = useMemo(() => todayInIst(), []);
  const maxDateIso = useMemo(() => addDays(todayIso, 365 * 3), [todayIso]);

  const [eventType, setEventType] = useState(
    initialValues?.eventType ?? theme.sample.eventType,
  );
  const [eventDate, setEventDate] = useState(
    initialValues?.eventDate ?? addDays(todayIso, theme.sample.daysOut),
  );
  const [budgetInr, setBudgetInr] = useState(
    String(initialValues?.budgetInr ?? theme.sample.budgetInr),
  );
  const [guestCount, setGuestCount] = useState(
    String(initialValues?.guestCount ?? theme.sample.guestCount),
  );
  const [notes, setNotes] = useState(initialValues?.notes ?? theme.sample.notes);
  const [errors, setErrors] = useState<FieldErrors>({});

  // Sync defaults whenever the user selects a different theme
  useEffect(() => {
    setEventType(initialValues?.eventType ?? theme.sample.eventType);
    setEventDate(
      initialValues?.eventDate ?? addDays(todayIso, theme.sample.daysOut),
    );
    setBudgetInr(String(initialValues?.budgetInr ?? theme.sample.budgetInr));
    setGuestCount(String(initialValues?.guestCount ?? theme.sample.guestCount));
    setNotes(initialValues?.notes ?? theme.sample.notes);
    setErrors({});
  }, [theme.id, initialValues, todayIso]);

  const numericBudget = Number(budgetInr);
  const numericGuests = Number(guestCount);
  const perGuest =
    Number.isFinite(numericBudget) &&
    Number.isFinite(numericGuests) &&
    numericGuests > 0
      ? Math.round(numericBudget / numericGuests)
      : 0;

  const daysUntil = eventDate ? diffDays(eventDate, todayIso) : null;

  const warnings = useMemo(() => {
    const list: string[] = [];
    if (daysUntil !== null && daysUntil >= 0 && daysUntil <= 5) {
      list.push(
        `Compressed timeline (${daysUntil} day${daysUntil === 1 ? '' : 's'} away): Quorum will compress checklist deadlines to today/tomorrow and surface vendor lead-time risks.`,
      );
    }
    if (perGuest > 0 && perGuest < 150) {
      list.push(
        `Tight per-guest budget (${formatInr(perGuest)}/guest): Devil's Advocate will closely audit food and logistics feasibility.`,
      );
    }
    return list;
  }, [daysUntil, perGuest]);

  const handleUseSample = () => {
    setEventType(theme.sample.eventType);
    setEventDate(addDays(todayIso, theme.sample.daysOut));
    setBudgetInr(String(theme.sample.budgetInr));
    setGuestCount(String(theme.sample.guestCount));
    setNotes(theme.sample.notes);
    setErrors({});
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: FieldErrors = {};

    const cleanType = eventType.trim();
    if (cleanType.length < 2 || cleanType.length > 60) {
      nextErrors.eventType = 'Enter an event name between 2 and 60 characters.';
    }

    const dateCheck = validateEventDate(eventDate, todayIso);
    if (!dateCheck.valid) {
      nextErrors.eventDate = dateCheck.reason;
    }

    const parsedBudget = Number(budgetInr);
    if (
      !Number.isFinite(parsedBudget) ||
      !Number.isInteger(parsedBudget) ||
      parsedBudget < 1000 ||
      parsedBudget > 50_000_000
    ) {
      nextErrors.budgetInr =
        'Budget must be a whole INR amount between ₹1,000 and ₹5,00,00,000.';
    }

    const parsedGuests = Number(guestCount);
    if (
      !Number.isFinite(parsedGuests) ||
      !Number.isInteger(parsedGuests) ||
      parsedGuests < 1 ||
      parsedGuests > 10_000
    ) {
      nextErrors.guestCount =
        'Guest count must be a whole number between 1 and 10,000.';
    }

    if (notes.trim().length > 500) {
      nextErrors.notes = 'Keep notes under 500 characters.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    onSubmitPlan({
      themeId: theme.id,
      eventType: cleanType,
      eventDate,
      budgetInr: parsedBudget,
      guestCount: parsedGuests,
      notes: notes.trim(),
    });
  };

  return (
    <section
      id="agent-lounge"
      className="border-b border-[var(--border)] py-16 sm:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[var(--primary)]">
              Step 2 of 3 · The Agent Lounge
            </p>
            <h2
              className="font-display mt-2 font-semibold tracking-tight text-[var(--ink)]"
              style={{
                fontSize: 'clamp(1.75rem, 3vw, 2.5rem)',
                lineHeight: 1.12,
              }}
            >
              Brief the trio on your {theme.label.toLowerCase()}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleUseSample}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 self-start rounded-xl border border-[var(--border)] bg-[var(--accent-soft)] px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-[var(--accent-ink)] transition-transform hover:-translate-y-0.5 sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Use sample data</span>
          </button>
        </div>

        <div className="mt-10 grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left: Theme-Aware Agent Greetings */}
          <div className="space-y-4 lg:col-span-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={theme.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
                {AGENTS.map((agent) => {
                  const message = theme.greetings[agent.id];
                  return (
                    <div
                      key={agent.id}
                      className="flex items-center gap-4 rounded-2xl border p-4 sm:p-5"
                      style={{
                        backgroundColor: agent.bgVar,
                        borderColor: agent.borderVar,
                      }}
                    >
                      <img
                        src={agent.image}
                        alt={agent.name}
                        referrerPolicy="no-referrer"
                        className="h-16 w-16 shrink-0 select-none object-contain mix-blend-multiply sm:h-20 sm:w-20"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span style={{ color: agent.inkVar }}>
                            {agent.name}
                          </span>
                          <span className="text-[var(--muted)]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[var(--muted)]">
                            {agent.role}
                          </span>
                        </div>
                        <p
                          className="mt-1.5 text-sm leading-relaxed"
                          style={{ color: agent.inkVar }}
                        >
                          &ldquo;{message}&rdquo;
                        </p>
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            </AnimatePresence>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <p className="text-xs font-semibold text-[var(--ink)]">
                Loaded Domain Risk Focus · {theme.label}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
                {theme.hints.join(' · ')}
              </p>
            </div>
          </div>

          {/* Right: Event Brief Form on invariant white work surface */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 lg:col-span-7"
          >
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="brief-event-type"
                  className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
                >
                  Event Name
                </label>
                <input
                  id="brief-event-type"
                  type="text"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value)}
                  maxLength={60}
                  placeholder="e.g., Annual Cultural Fest"
                  aria-invalid={Boolean(errors.eventType)}
                  className="w-full rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)] transition-colors focus:border-[var(--primary)]"
                />
                {errors.eventType && (
                  <p
                    role="alert"
                    className="mt-1.5 text-xs font-medium"
                    style={{ color: 'var(--status-critical-ink)' }}
                  >
                    {errors.eventType}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="brief-event-date"
                  className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
                >
                  Event Date (IST)
                </label>
                <input
                  id="brief-event-date"
                  type="date"
                  min={todayIso}
                  max={maxDateIso}
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  aria-invalid={Boolean(errors.eventDate)}
                  className="tnum w-full rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]"
                />
                {errors.eventDate && (
                  <p
                    role="alert"
                    className="mt-1.5 text-xs font-medium"
                    style={{ color: 'var(--status-critical-ink)' }}
                  >
                    {errors.eventDate}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="brief-guest-count"
                  className="mb-1.5 block text-sm font-semibold text-[var(--ink)]"
                >
                  Expected Guests
                </label>
                <input
                  id="brief-guest-count"
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  value={guestCount}
                  onChange={(e) => setGuestCount(e.target.value)}
                  aria-invalid={Boolean(errors.guestCount)}
                  className="tnum w-full rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]"
                />
                {errors.guestCount && (
                  <p
                    role="alert"
                    className="mt-1.5 text-xs font-medium"
                    style={{ color: 'var(--status-critical-ink)' }}
                  >
                    {errors.guestCount}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <label
                    htmlFor="brief-budget-inr"
                    className="text-sm font-semibold text-[var(--ink)]"
                  >
                    Total Budget Cap (INR)
                  </label>
                  {perGuest > 0 && (
                    <span className="font-mono-num text-xs font-medium text-[var(--muted)]">
                      {formatInr(perGuest)} / guest
                    </span>
                  )}
                </div>
                <input
                  id="brief-budget-inr"
                  type="number"
                  min={1000}
                  max={50000000}
                  step={500}
                  value={budgetInr}
                  onChange={(e) => setBudgetInr(e.target.value)}
                  aria-invalid={Boolean(errors.budgetInr)}
                  className="tnum w-full rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]"
                />
                {errors.budgetInr && (
                  <p
                    role="alert"
                    className="mt-1.5 text-xs font-medium"
                    style={{ color: 'var(--status-critical-ink)' }}
                  >
                    {errors.budgetInr}
                  </p>
                )}

                {/* Quick budget presets */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {[15000, 30000, 50000, 100000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBudgetInr(String(preset))}
                      className="tnum cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]"
                    >
                      {formatInr(preset)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="brief-notes"
                    className="text-sm font-semibold text-[var(--ink)]"
                  >
                    Notes &amp; Constraints (optional)
                  </label>
                  <span className="font-mono-num text-xs text-[var(--muted)]">
                    {notes.length} / 500
                  </span>
                </div>
                <textarea
                  id="brief-notes"
                  rows={3}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Outdoor stage, live band, veg snacks, college auditorium..."
                  className="w-full rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]"
                />
                <p className="mt-1.5 text-xs text-[var(--muted)]">
                  Avoid entering private phone numbers or emails—notes are
                  visible if you choose to share a plan.
                </p>
              </div>
            </div>

            {/* Non-blocking advisory warnings */}
            {warnings.length > 0 && (
              <div className="mt-5 space-y-2.5">
                {warnings.map((warning) => (
                  <div
                    key={warning}
                    className="flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-relaxed"
                    style={{
                      backgroundColor: 'var(--status-warning-bg)',
                      borderColor: 'var(--status-warning-border)',
                      color: 'var(--status-warning-ink)',
                    }}
                  >
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{warning}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-6">
              <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                <span>Streams live across up to 3 audit rounds</span>
              </div>

              <button
                type="submit"
                disabled={isRunning}
                className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-[var(--primary)] px-6 py-3.5 text-sm font-semibold whitespace-nowrap text-[var(--primary-fg)] transition-transform duration-150 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{isRunning ? 'War Room Running…' : 'Launch War Room'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
