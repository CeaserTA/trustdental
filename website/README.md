# Trust Dental public website

The public site serves Home, Privacy notice and a custom 404 from local content. Phase W2 adds an online request form and a receipt to the local development preview.

## Local review

Use Node.js 20.9 or newer. From this directory:

```text
npm ci
npm run dev
```

Open `http://localhost:3000`. To verify the production build, run `npm run build` and then `npm start`. Run `npm run typecheck` after a build or dev startup has generated Next.js route types.

Copy [.env.example](.env.example) to `.env.local` and set `SITE_URL` to change the canonical public origin. The value is read at build time for metadata, sitemap, robots and structured data.

## Booking preview

- Open `/book-appointment` using `npm run dev`. A Home service card selects that service for you. Closed days are disabled, and each availability lookup uses the selected service, dentist and Kampala date.
- The [public booking contract](../docs/api-contract.md#14-public-booking-w2-draft) describes the two development-only routes. The mock uses 30-minute appointments and a fixed set of occupied times. Restarting the dev server clears its rate counters and reference sequence. The mock does not retain patient contact details.
- The widget and server verification require network access to Cloudflare. Both default to [Cloudflare's published test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/). Optional `TURNSTILE_TEST_SITE_KEY` and `TURNSTILE_TEST_SECRET_KEY` overrides in `.env.local` let reviewers test failed or expired verification.
- The receipt is available immediately after a successful request. Its reference stays in page state and is omitted from the URL and sitemap. The production build retains call-to-book until the real booking API is connected.

## Content and images

- [Local site content](src/content/site.json) uses the [W0 public field map](../docs/design/website/SECTIONS.md). [getSite](src/content/site.ts) is the entry point for the public payload. Lists from the future API should contain visible records only.
- Weekly hours use Sunday = 0 through Saturday = 6 and clinic-local 24-hour time. Use `closed: true` for a scheduled closure and YYYY-MM-DD in `closed_dates` for a date-specific closure. Today’s hours are shown in the Africa/Kampala timezone.
- Use root-relative URLs for approved media bundled under `public/`. The photo, logo and map fallbacks render with the supplied content. The map embed needs no API key. It searches for the clinic address until verified latitude and longitude are entered, which also place the pin exactly and supply a directions link. A directions URL can be provided independently of the map.
- Inter is bundled locally through `next/font`. The Latin variable WOFF2 comes from [Google Fonts](https://fonts.google.com/specimen/Inter) and is distributed under its [SIL Open Font License](src/app/fonts/OFL.txt).
- The three insurance name tiles match the billing seed list. Logo permission and image provenance follow the [image register](../docs/design/IMAGE_SOURCES.md). The logos move at any partner count and stay still for visitors who prefer reduced motion.

## Design review

The [owner-requested layout update](../docs/design/DESIGN.md#owner-requested-layout-update-december-2026) supersedes the matching layout notes below.

Compared the production Home page with the W0 design at 1440px, 768px, 390px and 320px.

- The hero has the planned light-blue photo fallback and today’s hours in Kampala time. Highlights stay with the actions above the hero media on mobile.
- Service descriptions remain visible on phones, and each card links to booking with its service ID. At 320px the cards use one column. Headings use the seed copy and the essential section content.
- Step icon backplates and the white address card use the shared 6px radius. Dentist cards use initials pending the clinic’s portraits.
- The three seeded insurers appear as a centered static group of text tiles. The hours table keeps its labels on phones. The location provides directions to the seeded address and shows a map when coordinates are configured.
- The phone layout includes the final call to action, footer hours and copyright. The sticky booking label uses 14px text below 400px to fit on one line.

The W2 booking review used the mobile form and receipt references. The native date select disables closures, the three-column time grid shows free times, consent starts unchecked, and the security area uses the Turnstile widget. The receipt keeps the centered reference card and stacked phone actions.

## Local search handoff

1. Confirm the clinic's name, address, phone, hours and website URL with the owner. Use the same information on the site and on public listings.
2. Update the clinic's Google Business Profile with those details, including holiday closures and the appointment link.
3. Verify the live domain in Google Search Console and submit the live `/sitemap.xml`. Check the indexing status of Home and Privacy notice after deployment.

Replace the seeded contact values and clinician details with verified clinic information before launch. Have the clinic review the notice and consent copy before the booking form collects personal details.
