# Public website image sources

Phase W0 defines slots and the provenance record. The Stitch exports' temporary Google-hosted images are excluded as sources. The public site serves approved files from the project or the clinic's public media disk.

## Image slots

| Slot | Placement and crop | Preferred source | Without an approved asset |
| --- | --- | --- | --- |
| Hero photo | Home hero, 4:3 desktop and 16:10 mobile | Owner-approved Trust Dental photography showing a welcoming clinic interaction. Keep important faces in both crops. | Plain light-blue panel at the same aspect ratio. |
| Receptionist or reception photo | Opening hours and location, minimum 200px high on desktop and 16:10 on mobile | Owner-approved photograph of the clinic's reception or receptionist. Keep patient faces, records and screens out of the image. | Collapse the photo slot and keep hours, address and directions available. |
| Dentist portraits | One 4:3 image per visible profile, cropped around the face | Actual dentist portraits provided by Trust Dental with permission. | Neutral initials avatar in the same media slot. |
| Clinic logo | Brand mark in header and for social artwork | Original clinic artwork and permission from the owner. | Trust Dental wordmark and a simple TD mark using shared tokens. |
| Insurance logos | Optional image in one name tile for each visible insurer. Fit the official mark with contain sizing. | Insurer-supplied artwork, with documented permission for commercial use on the clinic site. | Full insurer name as a text tile. |
| Favicon | Square brand icon that stays legible at small sizes | Owner-approved brand mark or an original clinic initials mark. | Original TD favicon using shared tokens. |
| Social share image | Generated landscape card, 1200 × 630px handoff target | Original clinic artwork with approved brand assets and optional approved hero photo. | Generate with clinic name and shared colors. |

The owner approved online photographs of African people for the Home page in December 2026. This exception covers the hero. The owner also asked for online stand-in portraits in the dentist section during development. They must be replaced with the actual dentists before launch. The exception does not cover the clinic's reception.

## Sourcing and publishing

- Launch with clinic-owned, consented photography or the listed fallbacks, as the addendum excludes stock photography. For an owner-approved exception for a generic editorial image, use freely licensed photography from Pexels, Unsplash or Pixabay and prefer East African and especially Ugandan people and settings. Label imagery according to what it depicts. Only actual clinic or dentist photography may identify Trust Dental's premises or named staff.
- Verify the specific asset's commercial-use and adaptation terms, attribution requirements and any restrictions on identifiable people, property or brand marks before use. Keep the original source page and exact license URL or rights record. Get documented clinic approval and applicable permissions for recognizable staff and people before uploading.
- Download approved source files locally into the project for project-bundled use. Publish editable images through the optimized public media library. Never hotlink provider image URLs or use the export URLs. Keep patient files on the private disk and outside the public media workflow. Exclude visible personal records and strip unnecessary image metadata.
- Store editable alt text with each published image. Describe the actual scene in hero and reception photos. Identify the actual dentist in a portrait. Use the insurer's name as its logo alt text and hide duplicate marquee items from assistive technology. Provide a text description for social sharing. A decorative mark next to an equivalent visible brand label can have an empty rendered alt attribute.
- Optimize photos into responsive sizes for the approved crops and reserve display dimensions. Retain approved original artwork for future recrops. Use insurer artwork only under the owner's documented permission, even if a logo is publicly downloadable.

## Asset register

Record one row per chosen asset, including each insurer logo and dentist photo. The source URL is the asset's original page or owner delivery record, not a runtime image link. For clinic-owned and generated assets, record the creator and license or written permission in the same columns.

| Slot | Source URL or owner delivery record | Photographer or creator | License or permission and evidence | Local file or media ID | Status |
| --- | --- | --- | --- | --- | --- |
| Hero, main | https://commons.wikimedia.org/wiki/File:Focused_Dental_Treatment_with_Protective_Care.jpg | Jameswasswa (Wiki Loves Africa 2026 in Uganda) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit is required and shown in the Home footer. The cropped file stays under the same license. Checked 10 December 2026. | `website/public/images/dentist-treating-patient.jpg` | In use as a generic editorial image. Replace with clinic photography when available. |
| Hero, second | https://www.pexels.com/photo/dentist-in-medical-uniform-curing-patient-teeth-in-clinic-16903641/ | Shedrack Salami (Lagos) | [Pexels license](https://www.pexels.com/license/), free commercial use and modification, attribution optional. Checked 10 December 2026. | `website/public/images/dentist-at-work.jpg` | In use as a generic editorial image. Replace with clinic photography when available. |
| Receptionist / reception | Pending | Pending | Pending | Pending | Awaiting clinic photo |
| Stand-in portrait, Dr. Sarah Namutebi | https://www.pexels.com/photo/smiling-woman-in-doctor-uniform-18252406/ | Tessy Agbonome | [Pexels license](https://www.pexels.com/license/), free commercial use and modification, attribution optional. Checked 10 December 2026. | `website/public/images/dentists/portrait-1.jpg` | Temporary. This person is not the named dentist. Replace before launch. |
| Stand-in portrait, Dr. Peter Okello | https://www.pexels.com/photo/medical-professional-sitting-on-the-floor-while-looking-afar-5327658/ | Thirdman | [Pexels license](https://www.pexels.com/license/), free commercial use and modification, attribution optional. Checked 10 December 2026. | `website/public/images/dentists/portrait-2.jpg` | Temporary. This person is not the named dentist. Replace before launch. |
| Stand-in portrait, Dr. Grace Atuhaire | https://www.pexels.com/photo/a-nurse-wearing-a-scrub-suit-smiling-6129192/ | RDNE Stock project | [Pexels license](https://www.pexels.com/license/), free commercial use and modification, attribution optional. Checked 10 December 2026. | `website/public/images/dentists/portrait-3.jpg` | Temporary. This person is not the named dentist. Replace before launch. |
| Clinic logo | Pending | Pending | Pending | Pending | Awaiting brand artwork |
| Insurance logo, Old Mutual | https://en.wikipedia.org/wiki/File:Old_Mutual.svg | Old Mutual | Trademark of the insurer. Added at the owner's request. Written permission not yet on file. | `website/public/images/insurers/old-mutual.png` | Confirm permission before launch |
| Insurance logo, Jubilee | https://jubileeinsurance.com/ug/ | Jubilee | Trademark of the insurer. Added at the owner's request. Written permission not yet on file. | `website/public/images/insurers/jubilee.png` | Confirm permission before launch |
| Insurance logo, AAR | https://aar-insurance.ug/ | AAR | Trademark of the insurer. Added at the owner's request. Written permission not yet on file. | `website/public/images/insurers/aar.png` | Confirm permission before launch |
| Favicon | Pending | Pending | Pending | Pending | Awaiting artwork or original initials |
| Social share image | Clinic inputs pending | Record on creation | Record rights for all embedded assets | Pending | Awaiting generation |
