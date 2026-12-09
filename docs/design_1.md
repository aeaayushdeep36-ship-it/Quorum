# Design System & Color Specification: EventTrio

> **Scope Note**: Layout, component structure, and interaction details are intentionally left to you. This document specifies the complete **vibrant light-mode color system**, pre-decided per-theme tokens, fixed agent & severity colors, chart colors, focus and print rules, and WCAG AA contrast requirements.

## 1. Visual Direction: Vibrant Light-Mode Daylight Editorial

To avoid the dark-navy + neon-purple/cyan "AI template" look, EventTrio uses a **3-layer light-mode color system**:

1. **Theme-Reactive Outer Shell**: Selecting an event theme sets `data-theme="<id>"` on `<html>`, smoothly shifting `--canvas`, `--surface-subtle`, `--primary`, `--accent`, `--accent-soft`, `--accent-ink`, `--border`, `--ink`, and `--muted` over `500ms`. Every canvas is a warm or crisp tinted paper shade—never muddy gray and never sterile stark white everywhere.
2. **Invariant White Work Surface (`#FFFFFF`)**: Content cards, forms, War Room feeds, tables, and charts always sit on `#FFFFFF` with theme-tinted borders so data stays legible across every theme.
3. **Fixed Agent & Severity Identity Colors**: The three agents and Devil's Advocate status badges stay identical across all themes so users never have to re-learn who is speaking.

The product is **light-only by design**. Declare `color-scheme: light` so browsers do not force an automatic dark rendering of form controls and scrollbars.

## 2. Pre-Decided Theme Palettes (All 9 States)

There are **9 palettes**: the 8 selectable event themes (`cultural`, `techfest`, `workshop`, `sports`, `freshers`, `farewell`, `birthday`, `custom`) plus `welcome`, the neutral landing state that is never selectable. Every palette below is verified against **WCAG 2.1 AA**:
- `--ink` on `--canvas` and `--surface`: `>= 15.7:1` (AAA)
- `--muted` on `--canvas` and `--surface`: `>= 6.6:1` (AA+)
- `--primary-fg` (`#FFFFFF`) on `--primary`: `>= 4.6:1` (AA)
- `--accent-ink` on `--accent-soft`: `>= 6.4:1` (AA+)

These ratios must be **enforced by an automated test** (see `code_style.md`) that parses `themes.css`, so a future token edit cannot silently break accessibility.

### Master Token Table

| Theme (`data-theme`) | Mood | `--canvas` | `--surface-subtle` | `--primary` | `--accent` | `--accent-soft` | `--accent-ink` | `--ink` | `--muted` | `--border` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`welcome`** | Sunlit Paper & Vermilion | `#FFFDF9` | `#F6F2EA` | `#D9381E` | `#F59E0B` | `#FEF3C7` | `#92400E` | `#1C1917` | `#57534E` | `#E7E2D8` |
| **`cultural`** | Marigold & Vermilion | `#FFF8ED` | `#FDEFD9` | `#C83E1B` | `#F59E0B` | `#FEF0C7` | `#9A3412` | `#23150C` | `#6B4C35` | `#F2D7B6` |
| **`techfest`** | Klein Cobalt & Acid Lime | `#F4F7FF` | `#E8EEFF` | `#1D4ED8` | `#84CC16` | `#ECFCCB` | `#365314` | `#0F172A` | `#475569` | `#D4DFF7` |
| **`workshop`** | Botanical Emerald & Ochre | `#F3FAF6` | `#E3F4EB` | `#047857` | `#D97706` | `#FEF3C7` | `#92400E` | `#0D2219` | `#3E5C4E` | `#C9E5D6` |
| **`sports`** | Track Crimson & Solar Gold | `#FFF6F5` | `#FDE8E5` | `#C81E1E` | `#EAB308` | `#FEF9C3` | `#854D0E` | `#1F1212` | `#664747` | `#F4D0CB` |
| **`freshers`** | Tangerine Pop & Berry | `#FFF6F0` | `#FDE7DA` | `#C2410C` | `#DB2777` | `#FCE7F3` | `#9D174D` | `#24121B` | `#6A4756` | `#F5D0BD` |
| **`farewell`** | Champagne Blush & Mulberry | `#FDF7FA` | `#F6E9F0` | `#86198F` | `#EA580C` | `#FFEDD5` | `#9A3412` | `#231420` | `#664B5F` | `#EBD3E1` |
| **`birthday`** | Confetti Berry & Cerulean | `#FFF5F8` | `#FCE4EC` | `#BE185D` | `#0284C7` | `#E0F2FE` | `#075985` | `#26131C` | `#6B4858` | `#F5CCD9` |
| **`custom`** | Seafoam Paper & Teal | `#F4FAFA` | `#E2F3F3` | `#0F766E` | `#EA580C` | `#FFEDD5` | `#9A3412` | `#0F2024` | `#425E63` | `#CBE4E4` |

*(Shared across all themes: `--surface: #FFFFFF`, `--primary-fg: #FFFFFF`.)*

## 3. Fixed Agent & Status Palettes (Invariant Across Themes)

### Agent Identities (Zero AI-Purple)

| Agent | Role | Solid Badge (`#FFFFFF` text) | Soft Card / Chip Bg | Chip Text Ink | Border |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Mastermind** | Planner / Architect | `#1D4ED8` | `#EFF6FF` | `#1E40AF` | `#BFDBFE` |
| **Workhorse** | Builder / Executor | `#047857` | `#ECFDF5` | `#065F46` | `#A7F3D0` |
| **Devil's Advocate** | Critic / Risk Auditor | `#BE123C` | `#FFF1F2` | `#9F1239` | `#FECDD3` |

### Issue Severity & Resolution Tokens

| State | Text / Icon Ink | Soft Fill | Border |
| :--- | :--- | :--- | :--- |
| **Critical (`critical`)** | `#9F1239` | `#FFF1F2` | `#FDA4AF` |
| **Warning (`warning`)** | `#92400E` | `#FFFBEB` | `#FCD34D` |
| **Suggestion (`suggestion`)** | `#1E40AF` | `#EFF6FF` | `#93C5FD` |
| **Resolved / Fixed** | `#065F46` | `#ECFDF5` | `#6EE7B7` |

### Identity & Account UI

- **Username chip**: `--accent-soft` background, `--accent-ink` text, `1px` `--border` outline, prefixed with an `@` glyph (never color alone).
- **Recovery-link warning** ("Anyone with this link can take over your plans"): use the Warning severity tokens plus a warning icon.
- **Share state badge**: `Private` uses `--surface-subtle` + `--muted` text + lock icon; `Shared` uses the Suggestion tokens + link icon.
- **Destructive actions** (Delete plan, Delete all my data): Critical tokens, a trash icon, and an explicit text label; confirmation dialogs use the same tokens.

## 4. Data Visualization Palette (Budget Donut & Schedule Blocks)

Use this editorial 6-color sequence on `#FFFFFF` surfaces. Every mark must reach `>= 3:1` against white (WCAG 1.4.11), so the original bright marigold is replaced by a deeper tone, and each theme overrides any slice that would collide visually with its own `--primary`.

| Slot | Role | Default HEX | Contrast on `#FFFFFF` |
| :--- | :--- | :--- | :--- |
| Slice 1 | Primary Category (e.g., Venue / Food) | `var(--primary)` | `>= 4.6:1` |
| Slice 2 | Deep Marigold | `#D97706` | `3.2:1` |
| Slice 3 | Royal Cobalt | `#2563EB` | `5.2:1` |
| Slice 4 | Studio Emerald | `#059669` | `3.8:1` |
| Slice 5 | Berry Rose | `#DB2777` | `4.6:1` |
| Slice 6 | Warm Slate (Buffer / Misc) | `#64748B` | `4.8:1` |

**Per-theme collision overrides** (when `--primary` is too close to a default slice):

| Theme | Collides with | Override |
| :--- | :--- | :--- |
| `techfest` (cobalt primary) | Slice 3 | `--chart-3: #0E7490` (teal) |
| `workshop` (emerald primary) | Slice 4 | `--chart-4: #4D7C0F` (olive) |
| `custom` (teal primary) | Slice 4 | `--chart-4: #4D7C0F` (olive) |
| `birthday` (berry primary) | Slice 5 | `--chart-5: #C2410C` (burnt orange) |
| `sports` (crimson primary) | Slice 5 | `--chart-5: #0E7490` (teal) |

**Chart accessibility rules**:
- Separate adjacent slices and bars with a `2px` white stroke (`--chart-gap: #FFFFFF`).
- Never encode meaning by color alone: add direct text labels, legend text, and tabular values beside every donut or bar; add optional hatch patterns for schedule block categories.
- Use `font-variant-numeric: tabular-nums` on every chart value.

## 5. Copy-Paste `themes.css`

```css
:root,
[data-theme="welcome"] {
  color-scheme: light;

  --canvas: #FFFDF9;
  --surface: #FFFFFF;
  --surface-subtle: #F6F2EA;
  --ink: #1C1917;
  --muted: #57534E;
  --primary: #D9381E;
  --primary-fg: #FFFFFF;
  --accent: #F59E0B;
  --accent-soft: #FEF3C7;
  --accent-ink: #92400E;
  --border: #E7E2D8;

  /* Focus ring: ink on any canvas/surface is >= 15:1, well above the 3:1 UI minimum */
  --focus-ring: var(--ink);

  /* Invariant Agent Tokens */
  --agent-mastermind-solid: #1D4ED8;
  --agent-mastermind-bg: #EFF6FF;
  --agent-mastermind-ink: #1E40AF;
  --agent-mastermind-border: #BFDBFE;

  --agent-workhorse-solid: #047857;
  --agent-workhorse-bg: #ECFDF5;
  --agent-workhorse-ink: #065F46;
  --agent-workhorse-border: #A7F3D0;

  --agent-critic-solid: #BE123C;
  --agent-critic-bg: #FFF1F2;
  --agent-critic-ink: #9F1239;
  --agent-critic-border: #FECDD3;

  /* Invariant Severity & Status Tokens */
  --status-critical-ink: #9F1239;
  --status-critical-bg: #FFF1F2;
  --status-critical-border: #FDA4AF;

  --status-warning-ink: #92400E;
  --status-warning-bg: #FFFBEB;
  --status-warning-border: #FCD34D;

  --status-info-ink: #1E40AF;
  --status-info-bg: #EFF6FF;
  --status-info-border: #93C5FD;

  --status-resolved-ink: #065F46;
  --status-resolved-bg: #ECFDF5;
  --status-resolved-border: #6EE7B7;

  /* Chart Series (all marks >= 3:1 on #FFFFFF) */
  --chart-1: var(--primary);
  --chart-2: #D97706;
  --chart-3: #2563EB;
  --chart-4: #059669;
  --chart-5: #DB2777;
  --chart-6: #64748B;
  --chart-gap: #FFFFFF;
}

[data-theme="cultural"] {
  --canvas: #FFF8ED;
  --surface-subtle: #FDEFD9;
  --ink: #23150C;
  --muted: #6B4C35;
  --primary: #C83E1B;
  --accent: #F59E0B;
  --accent-soft: #FEF0C7;
  --accent-ink: #9A3412;
  --border: #F2D7B6;
}

[data-theme="techfest"] {
  --canvas: #F4F7FF;
  --surface-subtle: #E8EEFF;
  --ink: #0F172A;
  --muted: #475569;
  --primary: #1D4ED8;
  --accent: #84CC16;
  --accent-soft: #ECFCCB;
  --accent-ink: #365314;
  --border: #D4DFF7;
  --chart-3: #0E7490;
}

[data-theme="workshop"] {
  --canvas: #F3FAF6;
  --surface-subtle: #E3F4EB;
  --ink: #0D2219;
  --muted: #3E5C4E;
  --primary: #047857;
  --accent: #D97706;
  --accent-soft: #FEF3C7;
  --accent-ink: #92400E;
  --border: #C9E5D6;
  --chart-4: #4D7C0F;
}

[data-theme="sports"] {
  --canvas: #FFF6F5;
  --surface-subtle: #FDE8E5;
  --ink: #1F1212;
  --muted: #664747;
  --primary: #C81E1E;
  --accent: #EAB308;
  --accent-soft: #FEF9C3;
  --accent-ink: #854D0E;
  --border: #F4D0CB;
  --chart-5: #0E7490;
}

[data-theme="freshers"] {
  --canvas: #FFF6F0;
  --surface-subtle: #FDE7DA;
  --ink: #24121B;
  --muted: #6A4756;
  --primary: #C2410C;
  --accent: #DB2777;
  --accent-soft: #FCE7F3;
  --accent-ink: #9D174D;
  --border: #F5D0BD;
}

[data-theme="farewell"] {
  --canvas: #FDF7FA;
  --surface-subtle: #F6E9F0;
  --ink: #231420;
  --muted: #664B5F;
  --primary: #86198F;
  --accent: #EA580C;
  --accent-soft: #FFEDD5;
  --accent-ink: #9A3412;
  --border: #EBD3E1;
}

[data-theme="birthday"] {
  --canvas: #FFF5F8;
  --surface-subtle: #FCE4EC;
  --ink: #26131C;
  --muted: #6B4858;
  --primary: #BE185D;
  --accent: #0284C7;
  --accent-soft: #E0F2FE;
  --accent-ink: #075985;
  --border: #F5CCD9;
  --chart-5: #C2410C;
}

[data-theme="custom"] {
  --canvas: #F4FAFA;
  --surface-subtle: #E2F3F3;
  --ink: #0F2024;
  --muted: #425E63;
  --primary: #0F766E;
  --accent: #EA580C;
  --accent-soft: #FFEDD5;
  --accent-ink: #9A3412;
  --border: #CBE4E4;
  --chart-4: #4D7C0F;
}

body {
  background-color: var(--canvas);
  color: var(--ink);
  transition: background-color 500ms ease, color 300ms ease;
}

/* Visible keyboard focus on every interactive element (WCAG 2.4.7 / 1.4.11) */
:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

/* Tabular figures for money, per-guest costs, schedule times, and chart values */
.tnum,
[data-numeric] {
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  body,
  * {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
}

/* Windows High Contrast / forced colors: keep controls and focus visible */
@media (forced-colors: active) {
  :focus-visible {
    outline-color: Highlight;
  }
}

/* PDF export (browser print): white paper, no chrome, keep chart colors */
@media print {
  :root,
  [data-theme] {
    --canvas: #FFFFFF;
    --surface-subtle: #FFFFFF;
  }
  body {
    background: #FFFFFF;
    color: #000000;
  }
  .no-print {
    display: none !important;
  }
  * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  section,
  table,
  figure {
    break-inside: avoid;
  }
}
```

## 6. Color Usage Guardrails

- **Never use `--accent` as body text on white**: Bright accents like `#F59E0B` (Marigold) or `#84CC16` (Acid Lime) are strictly for decorative highlights, icons, borders, and progress bars. Whenever text sits on a tinted badge, pair `--accent-ink` with `--accent-soft`.
- **Never rely on color alone**: Always accompany red/amber/green status colors with explicit text badges (`Critical`, `Warning`, `Fixed`), icons, and, for charts, direct labels.
- **Tabular Numbers**: Apply `font-variant-numeric: tabular-nums` to all `₹` amounts, per-guest costs, and schedule times so animated fixes align cleanly.
- **Non-text contrast**: Borders that identify inputs, focus rings, chart marks, and icons that carry meaning must reach `>= 3:1` against their adjacent colors. Decorative `--border` hairlines on cards may be lighter, but **input borders** use `--muted` or `--ink` at `1px`.
- **No hardcoded hex in components**: Components consume only the CSS variables above (see `code_style.md`).
- **Fonts**: Self-host fonts (see `security.md`); pair a humanist serif for display headings with a clean sans for UI, and use a monospace-feature numeric set only where tabular alignment is needed.
