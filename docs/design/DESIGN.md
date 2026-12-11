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

## Public website

The [website addendum](../../Trust%20Dental%20Public%20Website%20and%20Online%20Booking%20%28Addendum%20Plan%29%20%281%29.md) governs public layout and content. Use the [section and field map](website/SECTIONS.md) and the [image register](IMAGE_SOURCES.md) for handoff. The four public Stitch exports establish the measurements below. The exports' CDN, markup, demo data and temporary images are reference material. Sizes are in CSS pixels, including utilities resolved at a 16px root.

### Owner-requested layout update (December 2026)

The owner asked for a wider, more modern Home page with photographs, and a wider, shorter booking form. Where they differ, these values replace the export measurements below. The palette is unchanged. The ban list and 6px radius still apply except where this section names an exception.

- Container: 1344px max with 32px desktop gutters. Main sections use 80px vertical padding on desktop and 40px on mobile. Hero title is 56 / 60 and section headings are 36px on desktop.
- Hero, following the owner's reference `inspiration/original-6bf6bfca815b200cce37da25e51a30c5.webp`: the headline runs into the steps cut from the main photo, with a second photo below the copy and a round clinic badge in the corner notch. From 1280px the photos are 580px and 360px wide, and the highlights and today's hours sit beside the second photo. Below that the photos share a row and the highlights follow. Keep the headline to two lines on desktop.
- Services, from the owner's `inspiration/original-e045292d1311d4be1387bb4b365ba19c.webp`: centered heading over a scrolling row of white cards with 24px corners, an 80px round icon on the top edge and arrow buttons below. The row is at most 1152px wide. The centered card is solid primary. Three cards show from 768px, and phones show one with the next card visible at the edge. Service icons are tooth drawings matched to the staff app's icon names.
- Booking steps: three numbered steps sit on a thin connecting line inside a pale-blue panel. Desktop shows them in a horizontal sequence, while phones put the numbers beside vertically stacked cards. Each card shows the editable step title and description. Keep the section free of booking actions.
- FAQ: centered heading and a single column of bordered question cards. The first answer opens by default with a light blue surface and a divider. Show a plus on collapsed questions and a minus on open questions. Center the Ask reception link below the cards.
- Insurance: heading, pause control and moving logos without tiles, at any partner count. Short lists repeat to fill the screen. This replaces the six-partner threshold. Pausing on hover, focus and touch and the static reduced-motion list still apply.
- Opening hours and location, from the owner's `inspiration/Screenshot 2026-12-10 033034.png`: contacts, one row per day with a line between the day and its hours, and the map, in three columns from 1280px. Below that the map spans the row under the other two, and phones stack all three. The map and any reception photo use 12px corners so the map attribution stays readable.
- Closing call to action, from the reference used for the hero: centered copy on a solid primary panel with 48px corners, 32px on mobile. The landing page footer uses the ink background with grouped contact information, visit links and an opening-hours panel. Copyright, privacy, social links and photo credits sit below a divider.
- Approved exceptions to the ban list: the solid primary panels and the large corners on hero photos, portraits, service cards and their round icons, the booking staircase and the closing panel. Buttons use 12px corners. Cards and form fields keep 6px.
- Insurance logos render in grayscale, at most 48px high on desktop and 40px on mobile.
- References reviewed: Aventura Dental Arts, Studio Brusco and Natalie Herzel on Awwwards, and Code Clinic and Primecare Dental Clinic in Kampala.
- Dentists, from the same reference: solid primary band with the heading beside the portraits on desktop, 17:20 portraits about 263px wide with 24px corners, centered name and specialty. The row scrolls and shows arrow buttons when the profiles do not fit. Missing portraits show initials. Home does not render `public_bio`.
- Booking form: 1152px max. Three columns from 1024px, two from 768px and one on phones. Time slots use nine, six and three columns.

### Color, shape and depth

Use the shared palette above. Page canvas is `background` #F8FAFC, cards and controls are `surface` #FFFFFF, and table headers, hover and disabled surfaces use `surface-subtle` #F1F5F9. Use 1px `border` #E2E8F0 and `border-strong` #CBD5E1 where a control needs a stronger outline. Text uses `text-primary` #0F172A, `text-secondary` #475569 and `text-muted` #64748B. Actions and focus use `primary` #2563EB, `primary-hover` #1D4ED8 and white `on-primary`. The emergency strip and hero image fallback use `primary-tint` #EFF6FF with `primary-tint-text` #1D4ED8 and `primary-tint-border` #BFDBFE. The booking reference uses #DC2626 for the invalid input border and #991B1B for its error text. Use the existing semantic error tokens for these colors.

Use flat white cards with 6px corners and 1px borders. The exports show a tinted address card and circular icon backplates. For handoff, use a white address card and 6px icon backplates. The public hero is a split content section on the page canvas. The main plan's ban list still applies, including gradients, glassmorphism, backdrop blur, purple or violet, emoji, Material icons, illustrations, promotional banners, oversized radii, colored cards, fake or decorative charts, dark mode, invented statistics, filler copy and heavy shadows. Pair Lucide line icons with visible labels. Use the shared 1.75px stroke.

### Grid, containers and spacing

| Layout | Desktop reference | Mobile reference |
| --- | --- | --- |
| Main container | 1152px max outer width, centered, with 24px gutters | Fluid with 16px gutters |
| FAQ and text measure | FAQ 896px max including gutters. Hero intro 576px max. Section intros 672px max. | Fluid within the gutters |
| Hero grid | 12 columns from 1024px, 6 columns each for copy and image, 32px gap | Single column, 16px group gap |
| Services | 4 columns from 1024px, 2 at 768px, 16px gap | 2 columns, 12px gap. Allow one column when text or zoom needs it. |
| Steps and dentists | 3 columns from 768px, 24px gap | Stack, 12px step gap and 16px dentist gap |
| Hours and location | 12 columns from 1024px, split 5/4/3 for hours, address and reception media, 24px gap | Stack in the order hours, reception media, address, with 16px gaps |
| Main home sections | Hero, services, steps, dentists, hours and FAQ use 32px outer plus 16px inner padding at each vertical edge, totaling 48px per edge. Heading-to-grid gap 24px. | 24px top and bottom, 16px group gaps. FAQ uses a 12px group gap. |
| Insurance, closing CTA and footer | 32px top and bottom. Insurance heading and action sit 24px from the track. CTA groups have a 16px gap, footer columns 24px. | 24px top and bottom. Insurance groups have a 16px gap, footer rows 8px. The mobile export omits the closing CTA. Stack it with the standard 16px gap. |
| Booking | No desktop booking export. Center the same single-column form within 512px for review. | 16px sides, 24px top and bottom. Intro 4px between lines and 24px below it. Form card 16px padding and 16px field-group gaps. |
| Booking received | Main 16px sides and 32px top/bottom. Center a 512px-max card below the 80px header in the available viewport. Card padding 32px, group gap 16px. | Same fluid card and padding. Stack the actions below 640px, then use equal columns with a 12px gap. |

The exports use spacing tokens of 4, 8, 12, 16, 24 and 32px. The reference's responsive utilities resolve to 640px (small), 768px (medium) and 1024px (large). Keep the white and off-white section rhythm with a 1px divider. Apply the sticky header offset to in-page navigation targets.

At the full 1152px container width, the inner grid is 1104px. This yields 536px per hero column, 264px per desktop service card and 352px per desktop step or dentist card. Heights grow with content. The desktop insurance reference extends its track 64px past each side of the clipping frame. The mobile track starts at the 16px gutter.

### Type scale

Use Inter throughout. The table lists size / line height in px, then weight and letter spacing in px. Phone numbers, times and booking references use tabular numerals.

| Role | Desktop | Mobile |
| --- | --- | --- |
| Hero title | 40 / 48, 600, −0.5 | 30 / 36, 600, −0.3 |
| Home section heading | 28 / 36, 600, −0.3 | 24 / 32, 600, −0.3 |
| Hero introduction | 18 / 28, 400, 0 | 16 / 24, 400, 0 |
| Standard public body, input text | 16 / 24, 400, 0 | 16 / 24, 400, 0 |
| Primary and secondary action text | 16 / 24, 500, 0 | 16 / 24, 500, 0 |
| Card and FAQ titles | 16 / 24, 600, −0.1 | Same, with 14 / 20, 600, 0 for compact service cards |
| Compact copy and labels | 14 / 20, 400 or 500, 0. Compact headings use 600. | Same. Steps, dentist bios, FAQ answers and insurance intro use 14 / 20, 400, 0. |
| Captions and small labels | Caption 12 / 16, 400, 0. Small label 12 / 16, 500, 0.1. | Same. Hero highlights use caption sizing. |
| Booking and receipt | Receipt heading 28 / 36, 600, −0.3. Reference code 24 / 32, 600, −0.3. | Booking heading 30 / 36, 600, −0.3. Receipt uses the same values as desktop. |

Use one H1 per page, logical heading levels and sentence case. Keep the receipt reference label in sentence case, following the shared voice rules.

### Components

| Component | Design and behavior |
| --- | --- |
| Emergency strip | Above the sticky header. Light blue, 1px tinted bottom border, centered 14/20 medium text and an underlined, semibold tap-to-call number. Desktop 8px vertical padding, 8px icon gap and 16px phone icon. Mobile 4px vertical padding and 16px side padding. Hide it when disabled or when text or phone is missing. |
| Header | White with a bottom border. Desktop height 80px, 36px brand mark, 12px brand gap, 24px navigation gap and persistent booking button. Mobile height 64px, 32px mark, 8px brand gap and a labeled 40px Menu button. The booking form replaces Menu with Call. The receipt reference has a simple brand-only header at 80px. |
| Buttons | Standard public actions are 48px tall with 6px corners and an 8px icon gap. Desktop hero and header use 24px horizontal padding. Compact actions generally use 16px. Mobile hero buttons are full width, with an 8px vertical gap. Compact Menu and Call controls use 40px height, 12px side padding and a 4px icon gap. Primary is blue with white text. Secondary is white with a border. |
| Hero | Clinic identity, family-focused headline and short intro, then Book appointment and Call now. Desktop actions wrap with a 12px gap. Place a compact white today's-hours card in the copy column and stack the photo below the copy on mobile. The hours card is required by the addendum and has no exported size. Use 16px padding and the shared border. |
| Highlight row | Four editable icon-and-label items in two columns. Desktop 16px column and 12px row gaps, a top border and 12px top padding. Mobile 8px grid gap and 4px top padding. The mobile export puts the image before the highlights. Keep highlights with the copy below the actions so reading order is consistent. |
| Service card | Equal-height white cards within each row. Desktop 24px padding, 8px internal gap and 20px icon. Mobile 12px padding, 4px gap and 16px icon. Let card height follow the content. Include the short description on mobile and link each card to booking with its service selected. |
| Step card | Three numbered steps. Desktop 24px padding, 12px internal gap, 48px icon backplate and 20px icon. Mobile 16px padding, 12px icon-to-copy gap, 40px backplate and stacked card rows. |
| Dentist card | Desktop 24px padding, mobile 16px. Use 12px internal spacing and a 4px gap between grouped text lines. Portrait is full-width 4:3, cover with the focal point near the top. Image fallback is a neutral initials avatar in the same slot. Show name, specialty and short bio. |
| Insurance tile | White with a 1px border and 6px radius. Exported desktop tiles are 176, 192, 208 or 224px wide and 80px high, with 16px side padding, 12px internal gap, 36px mark and 16px track gap. Mobile tiles are 176 or 192px wide and 64px high, with 12px padding, 8px internal gap, 32px mark and 12px track gap. Use these widths as sizing guides. Long names must remain readable. Show an approved logo with contain sizing or the full name as text. The initials boxes in the mock are visual stand-ins. Tiles are not links. Verify my insurance is a 48px tap-to-call action, full width on mobile. |
| Hours table and address | White bordered table with semantic day and hours headers and 1px row separators. Keep 16px horizontal and 12px vertical cell padding, right-aligned time and explicit Closed text. Address card padding is 24px desktop and 16px mobile. Directions is a 48px button. Provide the embedded map when configured and preserve a usable address and directions without it. |
| FAQ accordion | 16px item padding, 12px between items, white surface and border. The first example is open in both exports. Use keyboard-operable question triggers with visible focus and an expanded state. Answer has 12px top margin and padding on desktop, 8px on mobile, and a 1px divider. Chevron is 20px desktop and 16px mobile. |
| Closing CTA strip | White strip with heading and supporting line on the left and booking plus phone actions on the right when space permits. Stack the same content and 48px actions on narrow screens. |
| Footer | Desktop off-white with three groups for contact, hours and patient information. Mobile compact white column. Keep contact details, hours, booking, privacy and copyright at all widths. Use 14/20 for links and 12/16 for copyright. |
| Form fields | Labels above controls with a 4px gap, 14/20 medium labels and 16/24 values. Inputs, selects and radio rows are 48px tall with 12px inset padding, white fill, 1px border and a 6px radius. Textarea starts at three rows with 12px padding. Show helper text and inline errors, associate each with its field, and retain entered values on recoverable errors. |
| Time-slot buttons | Three equal columns, 8px gaps, 48px height and 14/20 medium tabular labels. Available is white and bordered, selected is blue with white text and an announced selected state. The export shows unavailable times disabled on the subtle surface. Offer only slots returned as free by the public API. |
| Consent checkbox | Start unchecked. Align the native checkbox 4px below the line top with a 12px gap to the 14/20 label. Give the label a comfortable touch area and keep the privacy link independently focusable. Require current versioned consent. The mock security box is 12px padded and illustrates layout. Production uses Turnstile below consent. |
| Sticky mobile bar | Home only. Fixed at the bottom with white fill and 1px top border. Two equal columns, 12px gap, 16px sides and 12px top/bottom padding. Call and Book appointment are 48px tall. The export reserves 96px below page content. Preserve that clearance and account for the device safe area so controls and footer links stay visible. |
| Receipt panel | Confirmation mark in a 56px tinted backplate with a 28px check. Reference inset is full width with 16px padding and 4px internal gaps. Both actions are 48px tall. Show the receipt only for a completed request. |

### Insurance motion and mobile-first rules

- The insurance marquee is the one approved continuous motion exception. At six or more visible partners, use one slow seamless track with hard clipping and no edge fade. Pause while hovered, while keyboard focus is in the marquee region, and on touch. Provide an accessible pause/resume control for ongoing movement and honor an explicit pause until the visitor resumes. Keep original tiles readable in logical order and the duplicated track hidden from screen readers and out of the tab order. Each logo's alt text is the insurer's name.
- With fewer than six partners use a centered static row that wraps if needed. With reduced motion use a wrapped static grid at any count. For zero partners hide the section. Elsewhere use the shared brief state-change timings and avoid decorative motion.
- Start with the phone reading order and size grids to the available width. Keep booking and tap-to-call actions reachable without hiding the footer or form controls. Make menus, FAQ triggers, calendar and form controls keyboard-operable, with visible focus and errors conveyed in text. Allow long names and labels to wrap. Restrict horizontal clipping to the moving insurance track.
- Keep navigation to Services, Dentists, Hours and location, FAQ and Book appointment. Show usable states for missing content and unavailable booking times. Use a single-column form and preserve the submit action rather than overlaying it with the Home bar.

### Public images

Hero crops are 4:3 desktop and 16:10 mobile, with a plain light-blue panel of the same ratio when missing. The reception photo uses a 200px minimum height on desktop and 16:10 on mobile. Reserve aspect ratio space, keep important faces inside both crops, and use responsive optimized image sizes. Use the public media library and editable alt text. See the [image register](IMAGE_SOURCES.md) for provenance, trademark permission and fallbacks.
