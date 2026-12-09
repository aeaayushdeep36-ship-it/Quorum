import { Play } from 'lucide-react';
import { motion } from 'motion/react';
import { DEMO_SCENARIOS, getThemeConfig, type DemoScenario } from '../config/themes';

interface DemoScenariosSectionProps {
  onLaunchScenario: (scenario: DemoScenario) => void;
}

export function DemoScenariosSection({
  onLaunchScenario,
}: DemoScenariosSectionProps) {
  return (
    <section
      id="demo-scenarios"
      className="border-b border-[var(--border)] py-16 sm:py-20"
    >
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[var(--primary)]">
              Verified Audit Scenarios · Demo Replay
            </p>
            <h2
              className="font-display mt-2 font-semibold tracking-tight text-[var(--ink)]"
              style={{
                fontSize: 'clamp(1.65rem, 2.8vw, 2.25rem)',
                lineHeight: 1.15,
              }}
            >
              Watch Devil&apos;s Advocate catch real planning traps
            </h2>
          </div>
          <p className="max-w-md text-sm text-[var(--muted)]">
            Each scenario runs our real deterministic validators on Round 1,
            exposes hidden flaws, and triggers targeted Round 2 repairs.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {DEMO_SCENARIOS.map((scenario, idx) => {
            const theme = getThemeConfig(scenario.themeId);
            return (
              <motion.div
                key={scenario.id}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{
                  duration: 0.4,
                  delay: idx * 0.06,
                  ease: [0.16, 1, 0.3, 1],
                }}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: theme.swatchPrimaryVar }}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-[var(--ink)]">
                      {theme.label}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tnum">{scenario.subtitle}</span>
                  </div>

                  <h3 className="font-display mt-3 text-xl font-semibold text-[var(--ink)]">
                    {scenario.label}
                  </h3>

                  <p className="mt-2.5 text-sm leading-relaxed text-[var(--muted)]">
                    {scenario.auditHighlight}
                  </p>
                </div>

                <div className="mt-6 border-t border-[var(--border)] pt-4">
                  <button
                    type="button"
                    onClick={() => onLaunchScenario(scenario)}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--ink)] transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary)] hover:text-[var(--primary-fg)]"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Run {scenario.label}</span>
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
