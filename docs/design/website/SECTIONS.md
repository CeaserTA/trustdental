# Public website sections

The [website addendum](../../../Trust%20Dental%20Public%20Website%20and%20Online%20Booking%20%28Addendum%20Plan%29%20%281%29.md) defines the five public pages. Route slugs and JSON paths below are W0 design proposals where the addendum names the content but leaves its wire format open. In particular, the addendum specifies `insurance_partners[]` with `id`, `name`, `logo_url` and `order`. This map does not freeze the API contract. Use the same content shape for the local content and the eventual `GET /api/v1/public/site` response.

For a failed content fetch use the last good payload, or bundled fallback content on first build. A missing optional field in a valid response means the section or element follows the empty behavior below. Never bring an admin-hidden item back from fallback data. All public lists respect visibility and display order. Required booking safety content must be available before the form can send a request.

## Shared page shell

| Position | Section | Content or field | When empty |
| --- | --- | --- | --- |
| Before header on Home | Emergency strip | `hero.emergency.enabled`, `hero.emergency.text`, `clinic.phone` | Hide the strip if disabled or missing text or phone. |
| Header | Clinic identity and navigation | `clinic.name`, `clinic.logo_url`, `clinic.logo_alt`. Home links target available sections. Booking uses a compact brand and call header and the receipt uses the brand alone. | Use Trust Dental as the brand fallback and its initials mark if there is no logo. Omit call when phone is absent and omit links to hidden sections. |
| After main, on Home, Privacy notice and 404 | Footer | `clinic.name`, `clinic.address`, `clinic.phone`, `clinic.email`, optional `clinic.whatsapp` and `clinic.social_links`, `hours.weekly`, fixed booking and privacy links, current year and clinic name for copyright | Omit individual missing contact values and the hours group if no schedule is published. Retain the route links and copyright. The booking and receipt mockups use a compact shell without the full footer. |
| Fixed bottom on mobile Home | Call and Book appointment | `clinic.phone`, booking route | Show booking as the sole, full-width action when phone is unavailable. |
| Document head | Search and sharing | `search_settings[page].title`, `search_settings[page].description`, `clinic.favicon_url`, generated share image from clinic identity and approved media | Use page-specific default metadata, clinic brand fallback icon and a generated text-only brand card. Canonical URLs use configured site origin. Mark the receipt `noindex` and omit it from the sitemap. |

## 1. Home (`/`)

The emergency strip and header precede the following sections. The footer and mobile bar follow the final CTA.

| Order | Section | Content or field | When empty |
| --- | --- | --- | --- |
| 1 | Hero | `clinic.name`, `clinic.tagline`, `hero.headline`, `hero.intro`, `hero.image_url`, `hero.image_alt`, `clinic.phone` and booking route. Then editable `hero.highlights[]` with `label`, `icon` and `enabled`, plus today's hours from `hours.weekly` and `hours.closed_dates` in Kampala time. | Fall back to clinic tagline, then clinic name for the H1. Omit absent intro, Call now and empty or disabled highlights. Hide the highlight group if none remain. Keep booking available. Use a plain light-blue media panel for a missing image. An explicit closure shows “Closed today”. Missing schedule shows “Today's hours unavailable” with an available phone link. |
| 2 | Services | Fixed heading and ordered `services[]` with `id`, public `name`, `public_description`, `icon` and `website_order`. Booking links use `/book-appointment?service_id=…`. | Hide the section and nav anchor if there are no visible services. Skip entries missing name or ID. Omit the description line when blank and use a neutral Lucide icon if the icon is missing or invalid. |
| 3 | How booking works | Fixed heading and three ordered `booking_steps[]` entries with editable `title` and `description`, paired with fixed Lucide icons. | Preserve the three steps with the addendum's neutral defaults when copy is missing. Use the configured address if mentioned in the visit step. |
| 4 | Dentists | Fixed heading and ordered `dentists[]` with public `id`, `name`, `specialty`, `public_bio`, `photo_url`, `photo_alt` and `display_order`. | Hide the section and anchor when no public profiles remain. Skip entries missing a name. Use initials for missing photos and omit blank specialty or bio. |
| 5 | Accepted insurance | Fixed heading, `insurance.intro`, ordered `insurance_partners[]`, and `clinic.phone` for Verify my insurance. The partner list is the visible subset of the billing provider directory. | No visible partners means hide the whole section. Empty `logo_url` means full insurer name as text. Use neutral default intro if needed and omit the call button if no phone. Use the static and motion rules in the design guide. |
| 6 | Opening hours and location | `hours.weekly`, `hours.closed_dates`, `clinic.name`, `clinic.address`, optional `clinic.address_note`, `clinic.map.latitude`, `clinic.map.longitude`, `clinic.map.directions_url`, `clinic.reception_image_url`, `clinic.reception_image_alt`. Keep the directions link next to the address. | Omit the weekly table if there are no hours and never infer closure from blank hours. Omit missing address lines and media. Use a configured directions link or valid coordinates for directions. An absent map or failed embed leaves those details readable. Hide the section and anchor if no hours or usable location remain. |
| 7 | FAQ | Fixed heading, ordered `faqs[]` with `question`, `answer` and `display_order`. Seed five questions. Include visible complete entries in FAQ structured data. | Skip incomplete pairs. Hide the section and anchor if no complete entries remain. |
| 8 | Final call to action | `cta.heading`, `cta.body`, booking route, `clinic.phone`. | Use “Ready to schedule your visit?” when heading is blank. Omit missing supporting text and phone. Retain booking action. |

Service icons are tooth drawings keyed by `services[].icon`, with a plain tooth for other names. The map embed uses the coordinates when set and the clinic address otherwise. `hero.second_image_url`, `hero.second_image_alt` and `hero.badge_text` fill the second hero photo and the round badge. `photo_credits[]` adds credits to the Home footer for photos whose license requires one. Accepted insurance shows the heading and logos only, so Home does not render `insurance.intro` or Verify my insurance.

Clinic structured data reads verified clinic name, address, phone, hours and map coordinates from the same payload. Omit absent properties and link only to available sections.

## 2. Book appointment (`/book-appointment`)

| Order | Section | Content or field | When empty or unavailable |
| --- | --- | --- | --- |
| 1 | Intro | Fixed title and a short explanation of staff confirmation by SMS or phone. Optional call action reads `clinic.phone`. | Omit call when phone is absent. |
| 2 | Service | Visible `services[].id` and `.name`. A valid `service_id` in the URL preselects the matching service and submits as `service_id`. | Ignore a stale or invalid preselection and ask the visitor to choose. With no bookable services, disable submission and show an unavailable message with the clinic phone if present. |
| 3 | Dentist | Visible `dentists[].id` and `.name`, submitted as nullable `preferred_dentist_id`. | Default to Any dentist. It remains the only choice when no public dentists are listed. |
| 4 | Preferred date | `hours.weekly` and `hours.closed_dates`. Permit tomorrow through 30 days ahead in clinic-local dates, excluding closures. | Begin unselected and honor the server as availability authority. If no date can be booked, show the unavailable state and clinic phone if present. |
| 5 | Preferred time | `GET /api/v1/public/availability?service_id=&dentist_id=&date=`. The selected slot supplies `preferred_starts_at`. | Wait for service and date. Show loading, no free slots or lookup failure with the appropriate next action. Clear the selection when service, dentist or date changes and let patients choose another time when availability changes. A request does not hold a slot. |
| 6 | Patient contact | Form entries `full_name`, `phone`, optional `email`. | Start blank. Show inline errors for missing required entries and send no email value if blank. |
| 7 | Previous visit | Form entry `is_returning_patient`, with `yes`, `no` and `unsure` choices. | Start unselected. Require an explicit choice with “Not sure” available. |
| 8 | Dental insurance | Optional `insurance_partners[].id` and `.name`, posted as `insurance_provider_id`. Other reveals `insurance_other` (100 characters maximum). No insurance and an unanswered question have null insurance values. | With zero displayed partners, retain Other and No insurance. Clear the other-name field on changing away from Other. Collect no member or policy number. |
| 9 | Reason for visit | Optional `reason` (300 characters maximum) with visible instruction to leave out medical details. | Blank submits no reason. |
| 10 | Consent | `consent.text`, `consent.version` and link to the Privacy notice reading `privacy_notice.body`. Required checkbox and version accompany the request. The server records `consent_given_at` and `consent_text_version`. | Start unchecked. Block submission and offer contact if the consent text, version or linked notice is unavailable. Reconfirm if the version changes. |
| 11 | Security check | Turnstile token, hidden honeypot and form-loaded timestamp. | While verification is unavailable or expired, keep entered values and offer retry. |
| 12 | Submit | `POST /api/v1/public/booking-requests` with the form fields. The success response supplies only the booking reference. | Prompt for missing required entries. Show recoverable validation, rate-limit and service errors in plain language. Preserve the form values and show the receipt only after a successful response with a reference. |

## 3. Booking received (`/booking-received`)

| Order | Section | Content or field | When empty |
| --- | --- | --- | --- |
| 1 | Receipt heading and explanation | Fixed “We have your request” and confirmation by SMS or phone. | For a direct visit without a successful submission reference, route to booking without displaying a success state. |
| 2 | Request reference and clinic phone | Reference from booking submission response and `clinic.phone`. | Never invent a reference. Omit the phone line when unavailable. |
| 3 | Next actions | Back to home and Call us using `clinic.phone`. | Retain Back to home when there is no phone. |

Display only the reference, clinic contact and fixed confirmation copy on the receipt. Keep the reference out of share metadata and provide no lookup controls.

## 4. Privacy notice (`/privacy`)

| Order | Section | Content or field | When empty |
| --- | --- | --- | --- |
| 1 | Title | Fixed “Privacy notice” H1. | Always present. |
| 2 | Notice body and version | `privacy_notice.body` and `privacy_notice.version`. The editable notice covers data collected, purpose, access, retention and deletion requests. | Show “The privacy notice is temporarily unavailable” and clinic contact when present. Do not accept booking submissions without a usable notice and versioned consent. |

## 5. 404 (unmatched route)

| Order | Section | Content or field | When empty |
| --- | --- | --- | --- |
| 1 | Page not found | Fixed title and one short, plain explanation. Return HTTP 404. | Always present. |
| 2 | Recovery actions | Fixed Home and Book appointment links, optional call link from `clinic.phone`. | Omit call if there is no phone. |

## Stitch review inventory

All exports are under [the Stitch screen directory](../screens/stitch_trust_dental_clinical_system/).

| Screen | W0 review |
| --- | --- |
| [Home desktop](../screens/stitch_trust_dental_clinical_system/website_home_desktop/code.html) | Checked split hero, multi-column grids, insurance tiles, hours, FAQ, final CTA and footer. Add today's hours and the map from the addendum. |
| [Home mobile](../screens/stitch_trust_dental_clinical_system/website_home_mobile/code.html) | Checked compact hero, cards and sticky actions. Add today's hours, map and final CTA. Keep service descriptions, hours and copyright at phone widths. |
| [Book appointment mobile](../screens/stitch_trust_dental_clinical_system/website_book_appointment_mobile/code.html) | Checked form order, slot and error states, conditional insurer field and consent. Replace the illustrated security widget with Turnstile and use unchecked initial consent. |
| [Booking received](../screens/stitch_trust_dental_clinical_system/website_booking_received/code.html) | Checked centered panel, reference inset and action layout. |
| [Booking requests](../screens/stitch_trust_dental_clinical_system/staff_booking_requests/code.html) | Checked staff status tabs, inbox, request detail, possible patient matches and actions. |
| [Website dentists](../screens/stitch_trust_dental_clinical_system/staff_website_dentists/code.html) | Checked public profile visibility, photo, specialty, bio and ordering controls. |
| [Website insurance partners](../screens/stitch_trust_dental_clinical_system/staff_website_insurance_partners/code.html) | Checked shared provider list, optional logo, visibility and ordering controls. |
| [Login](../screens/stitch_trust_dental_clinical_system/login/code.html), [Receptionist dashboard](../screens/stitch_trust_dental_clinical_system/receptionist_dashboard/code.html) | Checked staff form, action, metric and table density. |
| [Patients](../screens/stitch_trust_dental_clinical_system/patients/code.html), [Patient overview](../screens/stitch_trust_dental_clinical_system/patient_overview/code.html) | Checked shared navigation, table, divider, card and semantic alert treatments. |
| [Appointments week view](../screens/stitch_trust_dental_clinical_system/appointments_week_view/code.html), [Invoice](../screens/stitch_trust_dental_clinical_system/invoice_inv_000245/code.html) | Checked tabular time, status and dense data patterns against shared tokens. |

Privacy notice, 404 and wide booking layouts have no separate supplied export. Review those layouts against the shared design rules. W0 approval covers the public and new staff references and the documented adaptations above.
