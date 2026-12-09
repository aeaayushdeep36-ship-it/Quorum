import { AtSign } from 'lucide-react';

interface HeaderProps {
  username: string;
  planCount: number;
  scrollProgress: number;
  onGoHome: () => void;
  onNavigate: (selector: string) => void;
  onOpenAccount: () => void;
}

/**
 * Strict 3-zone editorial Top Bar Contract:
 * [Brand wordmark] — [4 single-line nav links] — [1 primary identity control]
 */
export function Header({
  username,
  planCount,
  scrollProgress,
  onGoHome,
  onNavigate,
  onOpenAccount,
}: HeaderProps) {
  return (
    <header
      className="no-print sticky top-0 z-40 border-b border-[var(--border)] transition-colors duration-500"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--canvas) 90%, transparent)',
        backdropFilter: 'blur(14px)',
      }}
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-5 sm:px-8">
        {/* Zone 1: Single clean wordmark */}
        <button
          type="button"
          onClick={onGoHome}
          className="font-display shrink-0 cursor-pointer whitespace-nowrap text-[22px] font-semibold tracking-tight text-[var(--ink)] transition-opacity hover:opacity-75"
        >
          Quorum
        </button>

        {/* Zone 2: 4 concise single-line text links */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-7 text-sm font-medium text-[var(--muted)] md:flex"
        >
          <button
            type="button"
            onClick={() => onNavigate('#how-it-works')}
            className="shrink-0 cursor-pointer whitespace-nowrap border-b border-transparent py-1 transition-colors hover:border-[var(--primary)] hover:text-[var(--ink)]"
          >
            How It Works
          </button>
          <button
            type="button"
            onClick={() => onNavigate('#theme-picker')}
            className="shrink-0 cursor-pointer whitespace-nowrap border-b border-transparent py-1 transition-colors hover:border-[var(--primary)] hover:text-[var(--ink)]"
          >
            Event Themes
          </button>
          <button
            type="button"
            onClick={() => onNavigate('#demo-scenarios')}
            className="shrink-0 cursor-pointer whitespace-nowrap border-b border-transparent py-1 transition-colors hover:border-[var(--primary)] hover:text-[var(--ink)]"
          >
            Live Scenarios
          </button>
          <button
            type="button"
            onClick={() => onNavigate('#your-plans')}
            className="shrink-0 cursor-pointer whitespace-nowrap border-b border-transparent py-1 transition-colors hover:border-[var(--primary)] hover:text-[var(--ink)]"
          >
            Your Plans{planCount > 0 ? ` (${planCount})` : ''}
          </button>
        </nav>

        {/* Zone 3: Username identity button per design.md §3 */}
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label={`Open account settings for ${username}`}
            className="inline-flex max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] transition-transform duration-150 hover:-translate-y-0.5"
          >
            <AtSign className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate whitespace-nowrap">{username}</span>
          </button>
        </div>
      </div>

      {/* Subtle scroll-progress hairline driven by Lenis */}
      <div className="h-[2px] w-full bg-transparent">
        <div
          className="h-full origin-left bg-[var(--primary)] transition-colors duration-500"
          style={{
            transform: `scaleX(${scrollProgress})`,
          }}
        />
      </div>
    </header>
  );
}
