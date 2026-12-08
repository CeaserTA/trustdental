---
name: "Trust Dental Clinical System"
description: "Clean, plain, high-usability clinical records design system for Trust Dental in Kampala, Uganda."
---

## Overview

Trust Dental is a dependable, plain-spoken dental clinic records system built for receptionists, dentists, and accountants in Kampala, Uganda. The visual language is inspired by pre-2020 clinical and administrative software, lightly modernized with crisp 1px borders, clean Inter typography, and shadcn/ui-style restraint. Light mode only, optimized for 1440px desktop workstations and adaptable to tablet viewports.

## Colors

The palette is strictly functional and high-contrast: a cool off-white canvas (`#F8FAFC`) supports pure white (`#FFFFFF`) cards, sidebar, and top bar separated by 1px `#E2E8F0` borders. Primary actions use clinical blue (`#2563EB`, hover `#1D4ED8`). Semantic status colors are reserved exclusively for appointment, billing, and dental chart states.

```yaml
colors:
  background: "#F8FAFC"
  surface: "#FFFFFF"
  surface-subtle: "#F1F5F9"
  border: "#E2E8F0"
  border-strong: "#CBD5E1"
  text-primary: "#0F172A"
  text-secondary: "#475569"
  text-muted: "#64748B"
  primary: "#2563EB"
  primary-hover: "#1D4ED8"
  on-primary: "#FFFFFF"
  primary-tint: "#EFF6FF"
  primary-tint-text: "#1D4ED8"
  primary-tint-border: "#BFDBFE"
  status-paid-bg: "#DCFCE7"
  status-paid-text: "#166534"
  status-paid-border: "#BBF7D0"
  status-pending-bg: "#FEF3C7"
  status-pending-text: "#92400E"
  status-pending-border: "#FDE68A"
  status-overdue-bg: "#FEE2E2"
  status-overdue-text: "#991B1B"
  status-overdue-border: "#FECACA"
  status-scheduled-bg: "#DBEAFE"
  status-scheduled-text: "#1E40AF"
  status-scheduled-border: "#BFDBFE"
  alert-danger-bg: "#FEF2F2"
  alert-danger-border: "#FECACA"
  alert-danger-text: "#991B1B"
  tooth-healthy: "#FFFFFF"
  tooth-cavity: "#FEE2E2"
  tooth-cavity-border: "#DC2626"
  tooth-filled: "#DBEAFE"
  tooth-filled-border: "#2563EB"
  tooth-missing: "#F1F5F9"
  tooth-missing-border: "#94A3B8"
  tooth-planned: "#FEF3C7"
  tooth-planned-border: "#D97706"
```

## Typography

All text uses **Inter** for maximum legibility across dense tables, patient records, and financial figures. Body copy is 14px, page titles are 24px semibold, and all numeric data (UGX amounts, times, patient numbers, invoice numbers) uses `tabular-nums`.

For icons, use inline Lucide-style `<svg>` line icons (`16px` or `18px`, `stroke="currentColor"`, `stroke-width="1.75"`, `fill="none"`), always paired next to a text label. Do not load or use Material Symbols or emoji.

```yaml
typography:
  page-title:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.3px
  section-title:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.2px
  card-title:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  metric-value:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.3px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-medium:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  body-semibold:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  caption:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first layout designed for 1440px screens with full tablet (`768px`–`1024px`) responsiveness:
- Fixed `240px` white left sidebar on desktop (`lg:w-60`), collapsing into a compact top/drawer navigation on tablet.
- Top bar (`64px` height) with page title, global patient search input (`40px` tall), and signed-in staff user menu.
- Standard `40px` (`h-10`) height for primary buttons, secondary buttons, text inputs, and select controls.
- Content area uses 24px padding on desktop and 16px on tablet, with 16px–24px grid gaps.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
```

## Elevation & Depth

Flat clinical hierarchy using crisp `1px` `#E2E8F0` borders (`border border-border`) rather than drop shadows or surface blurs. Almost no shadows; at most a hairline `shadow-xs` on interactive cards or dropdowns. No glassmorphism, no backdrop blur, and no heavy elevation.

## Shapes

Consistent `6px` corner radius (`rounded-md` / `rounded`) across cards, buttons, inputs, and table containers. Compact status badges use `4px` (`rounded-sm`) or `6px` (`rounded`). Never use overly rounded (`16px`+) cards or pill-shaped containers.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 6px
  lg: 6px
  full: 9999px
```

## Motion & Micro-interaction

Fast, understated state transitions for hover and focus feedback only. No decorative animations, no looping motion, and no layout-shifting transitions.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  panel-toggle:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, clinical, and plain-spoken. Sentence case for headings, table headers, navigation items, and button labels.
- **Domain formatting:** Patient numbers `TD-000123`, invoice numbers `INV-000245`, Ugandan Shillings `UGX 150,000`, Ugandan phone numbers `+256 772 123 456`, 24-hour or clear clinic time slots (`08:30`, `14:00`), and realistic Ugandan patient and clinician names.
- **Button labels:** Action-oriented verb phrases (`Register patient`, `Book appointment`, `Record payment`, `Check in`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`

## Do's and Don'ts

- **Do** use `#F8FAFC` background, `#FFFFFF` cards/sidebar, `1px` `#E2E8F0` borders, `#2563EB` primary buttons, and `6px` corner radius.
- **Do** pair every Lucide-style line icon with a clear text label.
- **Do** keep buttons and inputs `40px` (`h-10`) tall.
- **Don't** use gradients, glassmorphism, purple hues, emoji, illustrations, hero banners, very rounded cards, decorative charts, dark mode, or marketing-style layouts.
- **Don't** use Lorem ipsum or placeholder names.
