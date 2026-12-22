# Design System — Ughrani

Editorial print catalogue aesthetic: warm paper, black ink, one cobalt accent, thin 1px rules, square edges, no shadows, no gradients.

## Colours (CSS Variables)

| Token | Value | Usage |
|---|---|---|
| `--paper` | `#EDEBE6` | Page background |
| `--sheet` | `#F4F2ED` | Panels, inputs, drawers, empty states |
| `--ink` | `#141414` | Primary text |
| `--muted` | `#6D6A63` | Secondary text, helper labels, metadata |
| `--cobalt` | `#1F3FB0` | Brand wordmark, primary actions, active tabs, focus accents |
| `--rule` | `rgba(20, 20, 20, 0.9)` | 1px hairline borders and dividers |
| `--alert` | `#A3321F` | **Overdue and bounced states only** |

### Dark Mode (`:root[data-theme="dark"]`)
Toggled via the `ThemeToggle` control in `TopBar` (persisted in `localStorage["ughrani-theme"]` with a pre-paint script in `layout.tsx` to avoid flash):
`--paper #0E0E0D`, `--sheet #171715`, `--ink #EDEBE6`, `--muted #A09B91`, `--cobalt #3B64E8`, `--rule rgba(237,235,230,0.28)`, `--alert #E05A47`. Paper grain switches to subtle `mix-blend-mode: screen`.

## Typography (`next/font/google`)

- **Display / Editorial (`--font-newsreader`):** `Newsreader` 400 and italic 400 — page titles, large rupee amounts, party names.
- **UI / Data (`--font-inter-tight`):** `Inter Tight` 400, 500, 600 — controls, labels, navigation, tables.
- **Script Fallbacks:** `Noto Sans Gujarati` (`--font-noto-gujarati`) and `Noto Sans Devanagari` (`--font-noto-devanagari`).

### Scale & Rules
- **Page title:** Newsreader 400, `clamp(34px, 5vw, 64px)`, `line-height: 1`, `letter-spacing: -0.025em`.
- **Labels:** Inter Tight 600, `11px`, uppercase, `letter-spacing: 0.09em`.
- **Inputs & selects:** `16px` (prevents mobile zoom on iOS/Android).
- **Numbers & tables:** `font-variant-numeric: tabular-nums`.
- **Domain formatting:** Dates as `DD MMM YYYY` (`Asia/Kolkata`), amounts with Indian digit grouping (e.g. `₹4,20,000`).

## Shapes & Surfaces
- Borders are `1px solid var(--rule)` (or `--cobalt` / `--alert` where semantic).
- Corner radius: `0px`–`2px` max.
- **No card shadows.** **No gradients.**
- **Tags:** `21px` height boxed labels with `1px` border.
- **Buttons:** `44px` height (comfortable phone tap target). Default is outlined cobalt; primary is solid cobalt with white text.

## Layout
- **TopBar:** `84px` tall on desktop, `64px` on mobile, 3-column grid:
  1. Left: boxed back link
  2. Center: cobalt wordmark
  3. Right: small uppercase context label
- **Tabs:** Joined boxes separated by `1px` rules with a sliding cobalt active indicator.
- **DataTable:** Full hairline table on desktop (`md+`), automatically stacked into labelled rows on mobile.
- **Page scroll:** Normal document scrolling; no custom cursor.

## Texture & Motion
- **Paper grain:** Fixed full-viewport SVG fractal-noise overlay (`mix-blend-mode: multiply`, `pointer-events: none`).
- **Easing:** `cubic-bezier(0.2, 0.8, 0.2, 1)`.
- **Title reveal:** Titles slide up from an overflow-hidden mask.
- **Drawer reveal:** Side drawers reveal with `clip-path`.
- **Reduced motion:** All animations and transitions disable/collapse under `prefers-reduced-motion: reduce`.

## Core Components (`frontend/src/components/ui/`)
`Button`, `Tag`, `Field`, `Select`, `Tabs`, `DataTable`, `Drawer`, `Stat`, `EmptyState`, `Toast`, `TopBar`.

Preview all components live at `/styleguide`.
