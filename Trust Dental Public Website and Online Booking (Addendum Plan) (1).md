# Trust Dental: Public Website and Online Booking (Addendum Plan)

*Addendum to the main implementation plan. Version 1, 10 December 2026.*

## 1. Purpose and how this fits the main plan

This addendum adds a public website for Trust Dental, with online appointment booking, to the system already being built. It does not change the staff application. The main plan (PLAN.md) stays in force for everything it already covers, including its working rules, the design rules and the ban list. Where this document says something different for the public website, this document wins for the website only.

**Scope change:** online booking by patients, previously out of scope, is now in scope, as booking requests that staff confirm. Patient accounts remain out of scope.

**Agent working rules (same as PLAN.md section 1, plus these)**

1. Work one phase at a time and stop for the owner's review at the end of each phase. Use one git branch per phase, named `web-w0-design`, `web-w1-site`, and so on.
2. Update `PROGRESS.md` and `DECISIONS.md` every phase. Add the website endpoints and data to `docs/api-contract.md` before building them.
3. Do not interleave this work with an unfinished main-plan phase. Start each W phase only when the owner says so.
4. Do not add libraries beyond those listed in section 4 without asking.
5. Never commit secrets. The CAPTCHA keys, API URLs and revalidation secret live in `.env` files, with every variable documented in `.env.example`.
6. Content on the website is seeded and editable (see section 6). Do not label seeded content as sample, fake or placeholder anywhere in the UI. Do not invent credentials, awards, years of experience, patient counts, testimonials or reviews (see section 5).

## 2. Decisions already made

| Topic | Decision |
| --- | --- |
| Public site framework | Next.js (for search engine optimization), in its own folder `website/` |
| Backend | The existing Laravel API, with new public endpoints under `/api/v1/public` |
| Booking model | Booking requests, confirmed by a receptionist. Not instant booking. |
| Patient accounts | None. Patients do not log in or have profiles. |
| Content | Seeded now, fully editable by the Admin in the staff app, including image uploads |
| Branding | Same blue and design tokens as the staff app, but roomier and mobile first |
| Notifications | SMS to the patient on request received and confirmed, added in the SMS phase. Until then, staff call patients. |

## 3. Why no patient accounts

Patient accounts are not in the client's brief. They would add sign up, password reset, account recovery and verification flows, and expose medical and billing data to the public internet, which raises the security and legal burden a lot. Booking requests plus a phone call or SMS from the clinic cover what the clinic needs. A patient portal can be a separate future project. For now, the website collects only what a booking needs and shows nothing about existing patients.

## 4. Architecture

- **Repository layout:** add `website/` beside `frontend/` (staff app) and `backend/`. The website does not import code from `frontend/`. Copy the design tokens from `docs/design/DESIGN.md` into the website's Tailwind config.
- **Website stack:** Next.js (App Router) with TypeScript, Tailwind CSS, `next/font` (Inter), `next/image`, React Hook Form and Zod for the booking form, Cloudflare Turnstile for the CAPTCHA. Use shadcn/ui components only where they help (form fields, buttons, accordion for the FAQ, calendar or date picker). Keep the site light.
- **Rendering:** server components with data fetched from the API and cached. Use incremental revalidation (for example every 5 minutes) plus on-demand revalidation: when the Admin saves website content, the backend calls a protected revalidation endpoint on the website. If the API is unreachable at build or revalidation time, the site must still render from the last good content, with a bundled fallback content file for the very first build.
- **Public API:** stateless JSON endpoints under `/api/v1/public`. They use no cookies and no sessions, and are separate from the Sanctum staff authentication. CORS allows only the website's origin.
- **Domains (example):** `www.` for the website, `app.` for the staff app, `api.` for the API.
- **Hosting:** Verpex advertises Next.js and Node.js hosting packages, but the owner must confirm that the actual plan supports running a Node application (and how it is started and restarted). The owner has confirmed that the hosting plan can run a Node application, so Option A applies. The other options remain only as fallbacks:
  - **Option A (preferred):** run the Next.js site on a Verpex plan that supports Node, with revalidation working.
  - **Option B:** static export (`output: 'export'`) uploaded to normal Verpex hosting. Content changes then need a rebuild and upload, so the agent must produce a documented rebuild script.
  - **Option C:** host the website on a separate static or Node host, with the API staying on Verpex. Check each host's terms for commercial use first. Until the decision, build so that Option B remains possible: avoid features that force a server (no per-request cookies or headers, the booking form is a client component calling the public API).

## 5. Public site pages and content

Pages: Home, Book appointment, Booking received (thank you), Privacy notice, and a 404 page. Keep navigation to a few items: Services, Dentists, Hours and location, FAQ, and a persistent Book appointment button.

**Home page, in this order**

1. Hero: clinic name, short tagline, a primary Book appointment button, the phone number as a tap-to-call link, and a compact card with today's opening hours. If no hero image has been uploaded, use a plain light-blue panel instead of an image.
2. Services: a grid of cards from the editable services list (name, one short description, a Lucide icon), each linking to the booking page with that service preselected.
3. Dentists: cards with photo (or a neutral initials avatar), name, specialty and a two-sentence bio.
4. Opening hours and location: weekly hours table, address, an embedded map, and a Get directions link.
5. FAQ: an accordion with 5 questions.
6. A final call to action with the booking button and phone number.

**More home page sections.** Place *How booking works* between Services and Dentists, and *Accepted insurance* between Dentists and Opening hours and location.

- **How booking works:** three steps with icons: 1 Send a request, 2 We confirm by SMS or phone, 3 Visit us. The text is editable.
- **Accepted insurance:** a short heading, one line of text (for example "Not sure if your plan is covered? Call us and we will check before your visit."), and a slow, continuously moving row (a marquee) of the insurance partners the Admin has chosen to show, each as a logo or name tile. This marquee is the one approved exception to the minimal-motion rule in DESIGN.md. A tile shows the insurer's logo if one has been uploaded, otherwise the insurer's name as text. The marquee pauses on hover, keyboard focus and touch, and does not move for visitors who prefer reduced motion (the partners then show as a wrapped static grid). With fewer than 6 partners, show a static centered row instead of moving. The duplicated items used for a seamless loop are hidden from screen readers, and each logo has alt text with the insurer's name. Tiles are not links. A "Verify my insurance" button calls the clinic. If no partner is shown, hide the whole section.
- **Where partners come from:** the insurance providers already in the system (the same list billing uses). By default every active provider is shown, and the Admin can hide any of them. The website never keeps a separate insurance list.

**Hero design reference.** The owner likes the hero of bethelviewfamilydentistry.com. Reproduce its structure in our own style: a slim emergency strip above the header ("Dental emergency? Call now" with the phone number, editable and removable); a clear headline that speaks to the whole family; one short paragraph saying who the clinic serves; two buttons, a primary Book appointment and a secondary Call now; a large photo beside the headline on desktop (stacked below it on mobile); and a row of four small highlights with icons under the buttons (editable text, seeded with: All ages welcome, Request online in minutes, Open six days a week, Clear costs before treatment). Highlights must never claim something the clinic does not do, so the Admin can edit or turn them off.

**Insurance in the booking form.** Add an optional question "Do you have dental insurance?" with a choice of the accepted partners, plus Other (with a short free-text name, max 100 characters) and No insurance. Never collect a member or policy number online. Staff see the choice in the Booking requests inbox, and it pre-fills the patient's insurance when the request is confirmed.

**Data and API for insurance.** Add to `insurance_providers`: `show_on_website` (default true for active providers), `logo_media_id` (nullable), `website_order`. Add to `booking_requests`: `insurance_provider_id` (nullable) and `insurance_other` (nullable, max 100). The `GET /api/v1/public/site` payload gains `insurance_partners` (id, name, logo\_url, order). Add `PUT /api/v1/website/insurance-providers/{id}` (Admin) to change visibility, logo and order. In the staff app, add a Website > Insurance partners screen that lists the providers from the system with a show switch, logo upload and ordering, plus a link to the main insurance providers screen where providers are added or changed.

**Logo rights.** Insurer logos are trademarks. Default to text name tiles, and upload a logo only when the owner has permission to use it.

**Phase additions.** W1: The new home sections, including the insurance marquee, with the seeded insurance providers. W2: the insurance question in the booking form (mock). W3: the Insurance partners admin screen, and insurance shown in the Booking requests inbox. W4: the new fields, the payload and the endpoint. W5: verify end to end that a provider hidden in the staff app disappears from the live site.

**Footer:** contact details, hours, links to the privacy notice and the booking page, a copyright line.

**Content rules**

- Seeded content is realistic and neutral: a clinic name, a Kampala address, a phone number, three dentists with neutral two-sentence bios, eight services and five FAQs (suggested seed content in section 12).
- Do not invent credentials, awards, years of experience, patient numbers, "best dentist" claims, testimonials or star ratings. There is no testimonials section. If the clinic later has genuine reviews, a section can be added.
- No stock photography. Where an image is missing, use a neutral tinted block, an initials avatar or a Lucide icon. All images come from the media library.
- Every image has editable alt text.

## 6. Editable website content (staff app, Admin only)

Add a **Website** section to the staff app sidebar for the Admin, with these screens:

- **Clinic information:** clinic name, tagline, phone, WhatsApp number (optional), email, address, map location (coordinates and a Google Maps link), social links, logo, favicon.
- **Opening hours:** weekly hours, plus closed days (public holidays).
- **Hero and call to action text,** and the hero image (optional).
- **Services:** for each existing service, the public name, a short description, an icon (choose from a fixed Lucide set), a show-on-website switch and a display order. Prices are not shown on the website.
- **Dentists:** for each dentist user, a public profile: specialty, short bio, photo, show-on-website switch, display order.
- **FAQ:** add, edit, reorder, delete questions and answers.
- **Media library:** upload, preview, delete images, with alt text. Images are resized and optimized on upload.
- **Privacy notice and consent text:** editable rich text with a version number that increases on every edit.
- **Search settings:** page title and meta description for each page.

Saving content publishes it right away and triggers website revalidation. Show a clear "View website" link. The receptionist does not see this section.

**Important storage rule:** website images are public by nature, so store them on a separate `public` disk. Patient files stay on the private disk and are never exposed through it.

## 7. Booking request flow

**Patient side (no account)**

1. The patient taps Book appointment and picks a service. The service can arrive preselected from a service card.
2. Optionally picks a dentist (default: any dentist).
3. Picks a preferred date (from tomorrow up to 30 days ahead, closed days disabled) and then a preferred time from the available slots.
4. Enters full name, phone number, and optionally email.
5. Answers "Have you visited us before?" (yes, no, not sure), and optionally chooses their insurance (see the insurance notes in section 5).
6. Adds an optional short reason (max 300 characters, with a note not to include medical details).
7. Ticks the consent checkbox (with a link to the privacy notice), passes the CAPTCHA, and submits.
8. Sees a Booking received page: "We have your request. We will confirm by SMS or phone shortly." with the clinic phone number and a reference code such as BR-000123. The page does not show the patient's details back and offers no way to look the request up.

**Staff side**

- A **Booking requests** inbox in the staff app, with a count badge in the sidebar and a stat card on the receptionist and admin dashboards.
- Statuses: `new`, `confirmed`, `alternative_proposed`, `declined`, `spam`, `expired`.
- The receptionist opens a request and sees the details and a list of possible existing patients matched by phone number (visible to staff only).
- Actions:
  - **Confirm:** choose a dentist and a time (defaults to the requested one), and link to an existing patient or create a new one. The system re-checks that the slot is free (same conflict rules as normal scheduling), creates a real appointment with status `confirmed`, and marks the request `confirmed`.
  - **Propose another time:** record a new suggested time and a message. The status becomes `alternative_proposed`. The patient is contacted by SMS or phone, and if they agree the receptionist confirms.
  - **Decline:** with a reason from a short list plus a note.
  - **Mark as spam.**
- Requests still `new` after 7 days (configurable) become `expired`.
- Every status change is audited. Requests the staff app converts must link to the resulting appointment.

**Slots rule:** pending requests do not hold slots. The public availability list shows only times free of confirmed appointments, within working hours and not within the next 2 hours (configurable). The receptionist makes the final decision.

## 8. Public form protection requirements

These apply to every public endpoint and are mandatory.

1. **CAPTCHA:** Cloudflare Turnstile on the booking form. The backend verifies the token server-side with Cloudflare before saving. If verification fails, return a generic 422 error. Use Turnstile's published test keys in development and the real keys from `.env` in production.
2. **Rate limiting:** per IP, at most 5 booking submissions per hour and 60 availability lookups per minute. Per phone number, at most 3 booking requests per day. Return 429 with a plain message.
3. **Honeypot:** a hidden field that real users never fill. Silently accept and discard bot submissions without saving them or revealing why. Also reject submissions made implausibly fast (under 3 seconds after the form loads).
4. **No patient lookup:** the response to a submission must be identical whether or not the phone number matches an existing patient. Matching happens only inside the staff app. No public endpoint reveals whether any person is a patient.
5. **Data minimization:** collect only the fields in section 7. No national ID, date of birth, address or medical details on the public form. The reason field has a visible note and a length limit.
6. **Consent and privacy notice:** a required consent checkbox with a link to the privacy notice page. Store `consent_given_at` and `consent_text_version` with every request. The privacy notice explains what is collected, why, who sees it, how long it is kept, and how to ask for deletion. Uganda's Data Protection and Privacy Act (2019) applies to collecting personal data, so the owner should have the final notice and consent text reviewed by a qualified person before launch.
7. **Retention:** a scheduled command deletes declined, spam and expired requests after 90 days (configurable). Confirmed requests keep only what the linked appointment and patient record need.
8. **Validation and sanitization:** strict server-side validation (Ugandan phone number normalization, name and text length limits, enum checks), HTML stripped from free text, and escaped output everywhere staff view it.
9. **Abuse tracking:** store a hashed IP address and a user agent with each request for abuse investigation. Do not store raw IPs beyond what the server logs already keep.
10. **Transport and headers:** HTTPS only, secure headers on the website (Content-Security-Policy allowing only Turnstile and the map provider, no mixed content), and CORS restricted to the website origin.
11. **Errors:** never expose stack traces or internal messages. Use short, plain messages.
12. **Privacy in analytics:** if analytics are added, they must not capture form field values or the reference code. Do not add third-party trackers without asking.
13. **Confirmation safety:** confirming a request always re-validates availability and writes the appointment inside a database transaction.

## 9. SEO and performance requirements

- **Metadata:** unique title and meta description per page (from the editable search settings), canonical URLs, Open Graph and Twitter card tags, a generated social share image, `lang="en"`.
- **Structured data:** JSON-LD for the clinic (type `Dentist` or `LocalBusiness`) with name, address, phone, opening hours, map coordinates, and the FAQ page marked up as FAQPage. Generate it from the editable content, so it stays correct when content changes.
- **Crawling:** `sitemap.xml` and `robots.txt` generated by Next.js. The booking received page is `noindex`.
- **Content:** one `h1` per page, logical heading order, descriptive link text, meaningful alt text, and real text content (not text inside images).
- **Performance (mobile):** target Lighthouse scores of 90 or more for Performance, and 95 or more for Accessibility, Best Practices and SEO. Optimize images with `next/image`, load Inter through `next/font`, load the CAPTCHA only on the booking page, and avoid heavy animation or carousels.
- **Local search:** produce a short checklist for the owner covering Google Business Profile, Google Search Console (submit the sitemap), and consistent name, address and phone details across the site and listings.

## 10. Data model additions

Add migrations, models, factories and seeders. The staff-app tables already in PLAN.md are unchanged except where noted.

- `booking_requests`: reference (auto, for example BR-000123), full\_name, phone, email (nullable), service\_id, preferred\_dentist\_id (nullable), preferred\_starts\_at, is\_returning\_patient (yes, no, unsure), insurance\_provider\_id (nullable), insurance\_other (nullable), reason (nullable, max 300), consent\_given\_at, consent\_text\_version, status (new, confirmed, alternative\_proposed, declined, spam, expired), proposed\_starts\_at (nullable), staff\_note (nullable), decline\_reason (nullable), handled\_by (nullable), handled\_at (nullable), appointment\_id (nullable), patient\_id (nullable), ip\_hash, user\_agent, created\_at
- `website_settings`: key, value (json), updated\_by. Holds clinic info, hours, hero text, social links, search settings and the privacy notice text and version.
- `faqs`: question, answer, display\_order, is\_visible
- `site_media`: original\_name, stored\_path (public disk), mime\_type, size, width, height, alt\_text, uploaded\_by
- `dentist_profiles`: user\_id, specialty, public\_bio, photo\_media\_id (nullable), show\_on\_website, display\_order
- Changes to `services`: add public\_description, icon, show\_on\_website, website\_order. Changes to insurance\_providers: add show\_on\_website, logo\_media\_id, website\_order

All amounts and existing rules from PLAN.md still apply. Audit changes to website content, and every booking request status change.

## 11. API additions

Add these to `docs/api-contract.md` before building them.

**Public (no authentication, rate limited)**

- `GET /api/v1/public/site`: all website content in one payload (clinic info, hours, hero text, visible services, visible dentists, FAQs, privacy notice, consent text and version, search settings).
- `GET /api/v1/public/availability?service_id=&dentist_id=&date=`: free slots for that day.
- `POST /api/v1/public/booking-requests`: submit a request (fields from section 7, plus the Turnstile token, the honeypot field and the form-loaded timestamp). Returns only the reference code.

**Staff (authenticated, Sanctum)**

- `GET /api/v1/booking-requests` (filters: status, date, search), `GET /api/v1/booking-requests/{id}` (includes possible existing patients)
- `POST /api/v1/booking-requests/{id}/confirm`, `/propose`, `/decline`, `/spam`
- `GET /PUT /api/v1/website/settings`
- `GET, POST, PUT, DELETE /api/v1/website/faqs` and `PUT /api/v1/website/faqs/reorder`
- `PUT /api/v1/website/services/{id}`, `PUT /api/v1/website/dentists/{id}`
- `GET, POST, DELETE /api/v1/website/media`

**Permission matrix additions**

| Area | Admin | Dentist | Receptionist | Accountant |
| --- | --- | --- | --- | --- |
| Booking requests | Full | View | Full | None |
| Website content and media | Full | None | None | None |

## 12. Seed content (starting point, all editable)

Use this to seed the database and the fallback content file. The Admin replaces it with real details.

- **Clinic:** Trust Dental. Tagline: "Gentle, reliable dental care for the whole family."
- **Address:** Plot 24, Kampala Road, Kampala. **Phone:** +256 772 123 456. **Email:** info@trustdental.example
- **Hours:** Monday to Friday 8:00 to 17:00, Saturday 9:00 to 13:00, Sunday closed.
- **Services:** Check-up and cleaning, Fillings and restorations, Root canal treatment, Tooth extraction, Teeth whitening, Braces and alignment consultation, Children's dentistry, Dentures and crowns. Each gets a one-sentence neutral description.
- **Dentists:** Dr. Sarah Namutebi (general dentistry), Dr. Peter Okello (root canal and restorative care), Dr. Grace Atuhaire (children's dentistry). Each gets a neutral two-sentence bio with no claims about experience or qualifications.
- **FAQ:** How do I book an appointment? What should I bring to my first visit? Do you treat children? How do I pay and do you accept insurance? What should I do in a dental emergency?

## 13. Phases

Phases W0 to W3 are frontend work and can start as soon as the owner approves. Phases W4 and W5 need the main plan's Phase 11 (patients and appointments API) to be done. Phase W6 runs together with the main plan's SMS phase.

### Phase W0: Design approval

**Tasks**

- Add the approved Stitch screens (landing page desktop and mobile, booking form, booking received page, staff booking requests inbox, staff website content screen) to `docs/design/screens/`.
- Extend `DESIGN.md` with a short "Public website" section: larger type scale, more generous spacing, the section layout, and the mobile-first rules. Keep the same colors, radius and ban list.
- Write the section list and component list for the website.

**Acceptance**

- The owner and the client approve the designs. Real logo, photos, address and copy can still change later.

### Phase W1: Website pages with local content

**Goal:** the full public site, working on local seed content with no backend.

**Tasks**

- Create `website/` with Next.js, TypeScript, Tailwind, `next/font`, and tokens from `DESIGN.md`.
- Build a content layer that reads from a local JSON file matching the planned `GET /api/v1/public/site` response, so the later switch to the API changes only the data source.
- Build Home (all sections from section 5), the Privacy notice page, the 404 page, header, footer and a mobile menu.
- Implement the SEO requirements from section 9 (metadata, JSON-LD, sitemap, robots, social image) driven by the content file.
- Seed content from section 12.

**Acceptance**

- Mobile and desktop layouts match the approved designs. No section is empty or broken when a content item is missing (for example no photo or no map).
- Lighthouse targets from section 9 are met on the home page.

### Phase W2: Booking form (with mock API)

**Goal:** the complete booking journey in the browser, with a mock backend.

**Tasks**

- Booking page with the steps from section 7: service, dentist, date, time slot, details, consent, CAPTCHA (Turnstile test keys), submit.
- Mock the public availability and submission endpoints (for example with MSW or Next.js route handlers used only in development). Mocks must enforce the same validation, rate limit message and generic responses as the real API will.
- Validation with Zod, clear inline errors, loading and failure states, a Try again option, and a keyboard-friendly, mobile-friendly flow.
- Booking received page showing the reference code and phone number, marked `noindex`.
- The honeypot field and the form-loaded timestamp.

**Acceptance**

- A booking can be completed in under a minute on a phone.
- The form works with the keyboard and a screen reader, and every error is clear.

### Phase W3: Staff screens (with mock API)

**Goal:** the staff-app side, built on the existing mock layer.

**Tasks**

- Add the endpoints from section 11 to `docs/api-contract.md` and to the staff app's mock API and typed API modules.
- Booking requests inbox: list with status filters and counts, detail view with possible existing patients, and the confirm, propose another time, decline and spam actions. The sidebar badge and a dashboard stat card for new requests.
- Website section for the Admin: all screens from section 6, including the media library with upload.
- Role access as in section 11.

**Acceptance**

- In mock mode, a request submitted on the website appears in the inbox and can be confirmed into an appointment (if both apps share the mock, or via seeded requests otherwise).
- Receptionists cannot open the Website section. Accountants cannot open booking requests.

### Phase W4: Backend for booking and website content

**Tasks**

- Migrations, models and seeders for the tables in section 10.
- Public endpoints with all protections from section 8, including server-side Turnstile verification, rate limits, honeypot handling, identical responses for known and unknown phone numbers, and the retention command.
- Availability service built on the existing appointments, working hours and conflict logic.
- Staff endpoints for booking requests (including confirm, which creates the appointment in a transaction after a fresh availability check, and links or creates the patient) and for website content and media (public disk, resizing, alt text).
- Content save triggers a call to the website's revalidation endpoint, authenticated with a shared secret, and fails gracefully if the website is unreachable.
- Audit logging for all of the above.
- Switch the staff screens from mock to real for these modules.

**Acceptance**

- Tests cover rate limits, honeypot, CAPTCHA failure, identical responses for existing and new phone numbers, availability exclusion, confirm with conflict re-check, retention, and the permission matrix.
- No clinical or patient data can be reached from any public endpoint.

### Phase W5: Connect, test and deploy the website

**Tasks**

- Switch the website from the local content file and mock endpoints to the real public API, with caching and on-demand revalidation, and the bundled fallback content.
- Confirm the hosting option with the owner (section 4), then deploy the website with HTTPS and the right domain, and configure CORS and environment variables for production.
- Run an end-to-end test: submit a request on the live website, see it in the staff inbox, confirm it, and see the appointment in the calendar.
- Re-check Lighthouse, accessibility and the security headers on the live site.
- Give the owner the local search checklist (Google Business Profile, Search Console).

**Acceptance**

- The end-to-end flow works on the live site. Editing content in the staff app updates the website within the revalidation time.
- With the API stopped, the website still loads.

### Phase W6: SMS integration for booking

Run together with the main plan's SMS phase. Add these templates and automations:

- `booking_request_received`: sent to the patient when a request is submitted.
- `booking_confirmed`: sent when staff confirm, with date, time, dentist and clinic phone number.
- `booking_alternative`: sent when staff propose another time.
- `booking_declined`: sent when staff decline, inviting the patient to call.
- Respect opt-out and quiet hours rules from the main plan. Optionally add phone number verification by a one-time code on the booking form, only if spam proves to be a problem.

**Acceptance**

- With the fake SMS provider, each event sends the right message once. With real test credentials, a message is sent and its status updates.

## 14. Items the owner must provide

- Approval of the Stitch designs for the website and the staff booking screens
- Real logo, photos, address, opening hours, phone, email and dentist details (these can be entered later in the Website section)
- Details for running the Node application on the hosting plan (how it is started, restarted and updated)
- A Cloudflare account for Turnstile keys, and a domain name
- A reviewed privacy notice and consent text
- Confirmation from the client on booking details: how far ahead patients may book, the minimum notice time, whether any services should not be bookable online, and how quickly they will respond to requests

## 15. First instruction to the agent

Start with Phase W0 only, and only when the owner says so. When it is complete, stop, run its acceptance checks, update `PROGRESS.md`, and report. Do not begin Phase W1 until the owner approves.
