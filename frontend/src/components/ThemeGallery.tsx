import { ArrowRight, Check } from 'lucide-react';
import { motion } from 'motion/react';
import { THEMES, type ThemeConfig } from '../config/themes';
import type { SelectableThemeId } from '../shared/types';

interface ThemeGalleryProps {
  selectedThemeId: SelectableThemeId | null;
  onSelectTheme: (theme: ThemeConfig) => void;
}

export function ThemeGallery({
  selectedThemeId,
  onSelectTheme,
}: ThemeGalleryProps) {
  return (
    <section
      id="theme-picker"
      className="border-b border-[var(--border)] py-16 sm:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-xl">
            <p className="text-xs font-semibold tracking-wide text-[var(--primary)]">
              Step 1 of 3 · Choose Your Canvas
            </p>
            <h2
              className="font-display mt-2 font-semibold tracking-tight text-[var(--ink)]"
              style={{
                fontSize: 'clamp(1.85rem, 3.2vw, 2.65rem)',
                lineHeight: 1.12,
                textWrap: 'balance',
              }}
            >
              What are we planning?
            </h2>
          </div>

          <p className="max-w-md text-sm leading-relaxed text-[var(--muted)]">
            Selecting an event theme smoothly shifts Quorum&apos;s daylight
            editorial palette over 500ms and loads domain-specific risk rules
            for Mastermind and Devil&apos;s Advocate.
          </p>
        </div>

        {/* Asymmetric editorial grid: marquee themes span wider on desktop */}
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {THEMES.map((theme, idx) => {
            const isSelected = selectedThemeId === theme.id;
            return (
              <motion.button
                key={theme.id}
                type="button"
                onClick={() => onSelectTheme(theme)}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{
                  duration: 0.4,
                  delay: Math.min(idx * 0.04, 0.24),
                  ease: [0.16, 1, 0.3, 1],
                }}
                whileHover={{ y: -4 }}
                aria-pressed={isSelected}
                className="group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border bg-[var(--surface)] p-6 text-left transition-colors duration-200"
                style={{
                  borderColor: isSelected ? 'var(--primary)' : 'var(--border)',
                  boxShadow: isSelected
                    ? '0 0 0 1px var(--primary)'
                    : undefined,
                }}
              >
                {/* Top palette ribbon preview showing authentic theme swatch */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-[var(--border)]"
                      style={{ backgroundColor: theme.swatchCanvasVar }}
                    />
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: theme.swatchPrimaryVar }}
                    />
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: theme.swatchAccentVar }}
                    />
                  </div>

                  {isSelected ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)]">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Selected
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-[var(--muted)]">
                      {theme.mood}
                    </span>
                  )}
                </div>

                <div className="mt-5">
                  <h3 className="font-display text-xl font-semibold text-[var(--ink)] transition-colors group-hover:text-[var(--primary)]">
                    {theme.label}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                    {theme.summary}
                  </p>
                </div>

                {/* Clean unboxed metadata hints separated by middle dots */}
                <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-4">
                  <p className="truncate text-xs text-[var(--muted)]">
                    {theme.hints.join(' · ')}
                  </p>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[var(--primary)]"
                    aria-hidden="true"
                  />
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
