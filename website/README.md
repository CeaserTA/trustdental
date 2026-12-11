# Trust Dental public website

The public site reads website content and online booking data from the existing Laravel API. It serves bundled content on a cold start if Laravel is unavailable and keeps the last successful content during a failed refresh.

## Local review

Use Node.js 20.9 or newer. From this directory:

```text
npm ci
npm run dev
```

Open `http://localhost:3000`. To verify the production build, run `npm run build` and then `npm start`. Run `npm run typecheck` after a build or dev startup has generated Next.js route types.

Copy [.env.example](.env.example) to `.env.local`. Set `SITE_URL` for canonical URLs and `PUBLIC_API_ORIGIN` to the Laravel origin. The navbar's Staff login link uses the production API origin by default. Set `STAFF_APP_ORIGIN` when the staff frontend has its own origin or for a custom local port. Keep these values consistent at build and runtime.

## Booking and content verification

- Start Laravel using the [W4 setup](../README.md#w4-laravel-setup). Set Laravel's `PUBLIC_WEBSITE_ORIGIN` to the exact website origin, including the local port. For localhost, use the published Turnstile test secret in Laravel. With a loopback API, the website uses the published test site key when `TURNSTILE_SITE_KEY` is empty. Both require Cloudflare network access. [Cloudflare test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
- Open a service's booking link from Home and submit a request. The browser sends availability lookups and submissions to Laravel without staff cookies. The receipt holds the request reference in page state. Open the staff inbox, confirm the request, and check the appointment calendar. [Booking contract](../docs/api-contract.md#14-public-booking)
- Test caching and the revalidation hook with a production build. Give Laravel and Next.js the same `WEBSITE_REVALIDATION_SECRET`, point Laravel's `WEBSITE_REVALIDATION_URL` at the site's `/api/revalidate`, then edit public content through the staff app. Reload Home to trigger background revalidation. Subsequent requests pick up the new content. Manual reloads during the refresh may still show cached content.
- Stop Laravel and load Home and Privacy notice. A warm site should keep its last successful content. A cold build should render bundled content and show call-to-book.

## Content and images

- [Bundled site content](src/content/site.json) uses the [W0 public field map](../docs/design/website/SECTIONS.md). [The server content loader](src/content/site.server.ts) reads Laravel's published content and attempts to refresh after one minute. Manage the public clinic name, phone, address and opening hours in the staff app's Clinic Settings.
- Weekly hours use Sunday = 0 through Saturday = 6 and clinic-local 24-hour time. Use `closed: true` for a scheduled closure and YYYY-MM-DD in `closed_dates` for a date-specific closure. Today’s hours are shown in the Africa/Kampala timezone.
- Use root-relative URLs for approved media bundled under `public/`. The photo, logo and map fallbacks render with the supplied content. The map embed needs no API key. It searches for the clinic address until verified latitude and longitude are entered, which also place the pin exactly and supply a directions link. A directions URL can be provided independently of the map.
- Inter is bundled locally through `next/font`. The Latin variable WOFF2 comes from [Google Fonts](https://fonts.google.com/specimen/Inter) and is distributed under its [SIL Open Font License](src/app/fonts/OFL.txt).
- The three insurance name tiles match the billing seed list. Logo permission and image provenance follow the [image register](../docs/design/IMAGE_SOURCES.md). The logos move at any partner count and stay still for visitors who prefer reduced motion.

For production Node app setup and live verification, use the [Verpex W5 runbook](../docs/deployment-verpex.md#public-website-on-verpex-w5).

## Design review

The [owner-requested layout update](../docs/design/DESIGN.md#owner-requested-layout-update-december-2026) supersedes the matching layout notes below.

Compared the production Home page with the W0 design at 1440px, 768px, 390px and 320px.

- The hero has the planned light-blue photo fallback and today’s hours in Kampala time. Highlights stay with the actions above the hero media on mobile.
- Service descriptions remain visible on phones, and each card links to booking with its service ID. At 320px the cards use one column. Headings use the seed copy and the essential section content.
- Step icon backplates and the white address card use the shared 6px radius. Dentist cards use initials pending the clinic’s portraits.
- The three seeded insurers appear as a centered static group of text tiles. The hours table keeps its labels on phones. The location provides directions to the seeded address and shows a map when coordinates are configured.
- The phone layout includes the final call to action, footer hours and copyright. The sticky booking label uses 14px text below 400px to fit on one line.

The booking calendar disables weekly closure days, one-off closures and dates outside the booking window. Choosing a day loads available Kampala times and clears any previously selected time. Consent starts unchecked, and the security area uses the Turnstile widget. The receipt keeps the centered reference card and stacked phone actions.

## Local search handoff

1. Confirm the clinic's name, address, phone, hours and website URL with the owner. Use the same information on the site and on public listings.
2. Update the clinic's Google Business Profile with those details, including holiday closures and the appointment link.
3. Verify the live domain in Google Search Console and submit the live `/sitemap.xml`. Check the indexing status of Home and Privacy notice after deployment.

Replace the seeded contact values and clinician details with verified clinic information before launch. Have the clinic review the notice and consent copy before the booking form collects personal details.
