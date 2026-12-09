import type { ThemeId } from '../shared/types';

interface AmbientCanvasProps {
  activeTheme: ThemeId;
  scrollProgress: number;
}

/**
 * Subtle, theme-reactive daylight architectural canvas behind all content.
 * Uses only CSS variables and GPU-composited transforms for zero layout jank.
 */
export function AmbientCanvas({ activeTheme, scrollProgress }: AmbientCanvasProps) {
  const parallaxY = Math.round(scrollProgress * -90);
  const rotateDeg = Number((scrollProgress * 18).toFixed(2));

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden no-print"
      data-ambient-theme={activeTheme}
    >
      {/* Soft top-right sunlit wash that transitions smoothly over 500ms with data-theme */}
      <div
        className="ambient-drift-a absolute -top-36 -right-24 h-[520px] w-[520px] rounded-full opacity-55 transition-colors duration-500"
        style={{
          background:
            'radial-gradient(circle, var(--accent-soft) 0%, transparent 70%)',
        }}
      />

      {/* Soft lower-left paper tint wash */}
      <div
        className="ambient-drift-b absolute -bottom-44 -left-28 h-[560px] w-[560px] rounded-full opacity-60 transition-colors duration-500"
        style={{
          background:
            'radial-gradient(circle, var(--surface-subtle) 0%, transparent 72%)',
        }}
      />

      {/* Precision architectural drafting compass arcs reacting gently to scroll */}
      <svg
        viewBox="0 0 1200 900"
        fill="none"
        className="absolute inset-0 h-full w-full opacity-[0.38]"
        style={{
          transform: `translate3d(0, ${parallaxY}px, 0)`,
        }}
      >
        <g
          style={{
            transform: `rotate(${rotateDeg}deg)`,
            transformOrigin: '960px 220px',
          }}
        >
          <circle
            cx="960"
            cy="220"
            r="270"
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="6 8"
          />
          <circle
            cx="960"
            cy="220"
            r="170"
            stroke="var(--border)"
            strokeWidth="1"
          />
          <line
            x1="670"
            y1="220"
            x2="1250"
            y2="220"
            stroke="var(--border)"
            strokeWidth="0.75"
          />
          <line
            x1="960"
            y1="-60"
            x2="960"
            y2="520"
            stroke="var(--border)"
            strokeWidth="0.75"
          />
        </g>

        <g
          style={{
            transform: `rotate(${-rotateDeg * 0.7}deg)`,
            transformOrigin: '160px 720px',
          }}
        >
          <circle
            cx="160"
            cy="720"
            r="220"
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="4 10"
          />
          <circle
            cx="160"
            cy="720"
            r="110"
            stroke="var(--border)"
            strokeWidth="0.75"
          />
        </g>
      </svg>
    </div>
  );
}
