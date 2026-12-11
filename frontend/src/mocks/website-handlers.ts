import { http, HttpResponse } from "msw";
import { z } from "zod";
import { websiteIcons, websitePreviewEnabled, type WebsiteAdminData, type WebsiteMedia } from "@/api/website-admin";
import { loadMockDb, type MockDatabase } from "@/mocks/db";
import { seedWebsite } from "@/mocks/website-seed";
import { mockError, readMockJson, saveWebsiteMock, withWebsiteSession } from "@/mocks/website-session";

const route = "/api/v1/website";
const mediaId = z.number().int().positive().nullable();
const short = z.string().trim().max(200);
const note = z.string().trim().max(2_000);
const https = z.union([z.literal(""), z.string().url().startsWith("https://").max(500)]);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const hours = z.object({
  weekly: z.array(z.object({ day: z.number().int().min(0).max(6), closed: z.boolean(), opens: time, closes: time })
    .refine(day => day.closed || day.opens < day.closes)).length(7).refine(week => new Set(week.map(day => day.day)).size === 7),
  closed_dates: z.array(z.string().date()).max(100).transform(list => [...new Set(list)].sort()),
});
const clinic = z.object({
  name: short.min(1), tagline: short, phone: short, whatsapp: short, email: z.union([z.literal(""), short.email()]),
  address: short, address_note: short, map: z.object({
    latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(), directions_url: https,
  }).refine(map => (map.latitude === null) === (map.longitude === null)),
  social_links: z.array(z.object({ label: short.min(1), url: https.refine(Boolean) })).max(10),
  logo_media_id: mediaId, favicon_media_id: mediaId, reception_media_id: mediaId,
});
const hero = z.object({
  headline: short, intro: note, image_media_id: mediaId, emergency: z.object({ enabled: z.boolean(), text: short }),
  highlights: z.array(z.object({ label: short, enabled: z.boolean(), icon: z.enum(websiteIcons) })).length(4),
  cta: z.object({ heading: short, body: note }),
  booking_steps: z.array(z.object({ title: short, description: note })).length(3), insurance_intro: note,
});
const privacy = z.object({
  version: z.number().int().positive(), body: z.array(z.object({ heading: short, text: note.min(1) })).min(1).max(20),
  consent_text: note.min(1),
});
const searchPage = z.object({ title: z.string().trim().max(120), description: z.string().trim().max(300) });
const settingsSchema = z.discriminatedUnion("section", [
  z.object({ section: z.literal("clinic"), values: clinic }),
  z.object({ section: z.literal("hours"), values: hours }),
  z.object({ section: z.literal("hero"), values: hero }),
  z.object({ section: z.literal("privacy"), values: privacy }),
  z.object({ section: z.literal("search_settings"), values: z.object({
    home: searchPage, booking: searchPage, booking_received: searchPage, privacy: searchPage, not_found: searchPage,
  }) }),
]);
const visible = z.object({ show_on_website: z.boolean(), website_order: z.number().int().min(0).max(9999) });
const service = visible.extend({ public_name: short.min(1), public_description: note, icon: z.enum(websiteIcons) });
const dentist = visible.extend({ specialty: short, public_bio: note, photo_media_id: mediaId });
const insurer = visible.extend({ logo_media_id: mediaId });
const faq = z.object({ question: short.min(1), answer: note.min(1), is_visible: z.boolean() });
const altSchema = z.string().trim().min(1).max(200);

function website(db: MockDatabase) {
  return db.website ??= seedWebsite();
}

function adminData(db: MockDatabase): WebsiteAdminData {
  const state = website(db);
  return {
    ...state.settings,
    clinic: {
      ...state.settings.clinic, name: db.settings.clinic_name, phone: db.settings.phone, address: db.settings.address,
    },
    catalogs: {
      services: db.services.map(({ id, name, is_active }, index) => ({
        id, name, is_active, ...(state.services[id] ?? {
          public_name: name, public_description: "", icon: "check",
          show_on_website: is_active, website_order: index + 1,
        }),
      })),
      dentists: db.users.filter(user => user.role === "dentist").map(({ id, name, is_active }, index) => ({
        id, name, is_active, ...(state.dentists[id] ?? {
          specialty: "", public_bio: "", photo_media_id: null,
          show_on_website: is_active, website_order: index + 1,
        }),
      })),
      "insurance-providers": db.insuranceProviders.map(({ id, name, is_active }, index) => ({
        id, name, is_active, ...(state.insurers[id] ?? { logo_media_id: null, show_on_website: is_active, website_order: index + 1 }),
      })),
    },
  };
}

function publicSite(db: MockDatabase) {
  const { clinic, hours, hero, privacy, search_settings, catalogs } = adminData(db);
  const state = website(db);
  const image = (id: number | null) => state.media.find(item => item.id === id);
  const visibleRows = <T extends { is_active: boolean; show_on_website: boolean; website_order: number }>(rows: T[]) =>
    rows.filter(row => row.is_active && row.show_on_website).sort((a, b) => a.website_order - b.website_order);
  const { logo_media_id, favicon_media_id, reception_media_id, ...clinicFields } = clinic;
  const { image_media_id, cta, booking_steps, insurance_intro, ...heroFields } = hero;
  return {
    clinic: { ...clinicFields, logo_url: image(logo_media_id)?.url ?? null, logo_alt: image(logo_media_id)?.alt_text,
      favicon_url: image(favicon_media_id)?.url ?? null, reception_image_url: image(reception_media_id)?.url ?? null,
      reception_image_alt: image(reception_media_id)?.alt_text },
    hours, hero: { ...heroFields, image_url: image(image_media_id)?.url ?? null, image_alt: image(image_media_id)?.alt_text },
    cta, booking_steps, insurance: { intro: insurance_intro },
    services: visibleRows(catalogs.services).map(({ id, public_name: name, public_description, icon, website_order }) =>
      ({ id, name, public_description, icon, website_order })),
    dentists: visibleRows(catalogs.dentists).map(({ id, name, specialty, public_bio, photo_media_id, website_order }) =>
      ({ id, name, specialty, public_bio, photo_url: image(photo_media_id)?.url ?? null,
        photo_alt: image(photo_media_id)?.alt_text, display_order: website_order })),
    insurance_partners: visibleRows(catalogs["insurance-providers"]).map(({ id, name, logo_media_id, website_order }) =>
      ({ id, name, logo_url: image(logo_media_id)?.url ?? null, order: website_order })),
    faqs: state.faqs.filter(item => item.is_visible).map(({ question, answer, display_order }) => ({ question, answer, display_order })),
    privacy_notice: { version: privacy.version, body: privacy.body },
    consent: { version: privacy.version, text: privacy.consent_text }, search_settings,
  };
}

type ContentAudit = {
  type: string; id: number; action?: "created" | "updated" | "deleted";
  before?: Record<string, unknown>; after?: Record<string, unknown>;
};
const admin = (handle: (db: MockDatabase, commit: (response: Response, audit: ContentAudit) => Response) => Response) =>
  withWebsiteSession(websitePreviewEnabled(), "website.manage", (db, user) => handle(db, (response, audit) => {
    db.auditLogs.unshift({
      id: Math.max(0, ...db.auditLogs.map(row => row.id)) + 1, user_id: user.id, user_name: user.name,
      action: audit.action ?? "updated", auditable_type: audit.type, auditable_id: audit.id, is_financial: false,
      old_values: audit.before ?? null, new_values: audit.after ?? null, created_at: new Date().toISOString(),
    });
    return saveWebsiteMock(db, response);
  }));
const data = <T>(value: T, status = 200) => HttpResponse.json({ data: value }, { status });
const invalid = (message = "Check the values and try again.") => mockError(422, message);
const hasImage = (db: MockDatabase, id: number | null) => id === null || website(db).media.some(item => item.id === id);

async function optimize(file: File, alt_text: string): Promise<Omit<WebsiteMedia, "id">> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG or WebP image up to 5 MB.");
  }
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The browser could not resize this image.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/webp", 0.78);
    if (!url.startsWith("data:image/webp;base64,")) throw new Error("The browser could not optimize this image.");
    const bytes = url.slice(url.indexOf(",") + 1);
    const size = Math.floor(bytes.length * 3 / 4) - (bytes.endsWith("==") ? 2 : bytes.endsWith("=") ? 1 : 0);
    return { original_name: file.name, url, alt_text, width: canvas.width, height: canvas.height, size, mime_type: "image/webp" };
  } finally {
    bitmap.close();
  }
}

export const websiteHandlers = [
  http.get("/api/v1/public/site", () => websitePreviewEnabled() ? HttpResponse.json(publicSite(loadMockDb())) : mockError(404, "Page not found.")),
  http.get(`${route}/settings`, () => admin(db => data(adminData(db)))),
  http.put(`${route}/settings`, async ({ request }) => {
    const input = settingsSchema.safeParse(await readMockJson(request));
    return admin((db, commit) => {
      if (!input.success) return invalid("Check the required fields, dates, opening times and links.");
      const { section, values } = input.data;
      const state = website(db);
      if (section === "clinic" && ![values.logo_media_id, values.favicon_media_id, values.reception_media_id].every(id => hasImage(db, id))) return invalid("Choose images from the media library.");
      if (section === "hero" && !hasImage(db, values.image_media_id)) return invalid("Choose an image from the media library.");
      if (section === "privacy") {
        const previous = state.settings.privacy;
        if (values.version !== previous.version) return mockError(409, "The notice was updated elsewhere. Reload it before editing.");
        const changed = values.consent_text !== previous.consent_text || JSON.stringify(values.body) !== JSON.stringify(previous.body);
        values.version = previous.version + (changed ? 1 : 0);
      }
      const before = state.settings[section];
      Object.assign(state.settings, { [section]: values });
      return commit(data(adminData(db)), { type: "WebsiteSettings", id: 1, before: { [section]: before }, after: { [section]: values } });
    });
  }),
  http.put(`${route}/services/:id`, async ({ params, request }) => {
    const input = service.safeParse(await readMockJson(request));
    return admin((db, commit) => {
      const item = db.services.find(row => row.id === Number(params.id));
      if (!item) return mockError(404, "Service not found.");
      if (!input.success) return invalid("Enter a public name and valid display order.");
      const before = website(db).services[item.id];
      website(db).services[item.id] = input.data;
      return commit(data({ id: item.id, name: item.name, is_active: item.is_active, ...input.data }),
        { type: "WebsiteService", id: item.id, before, after: input.data });
    });
  }),
  http.put(`${route}/dentists/:id`, async ({ params, request }) => {
    const input = dentist.safeParse(await readMockJson(request));
    return admin((db, commit) => {
      const item = db.users.find(row => row.id === Number(params.id) && row.role === "dentist");
      if (!item) return mockError(404, "Dentist not found.");
      if (!input.success || !hasImage(db, input.data.photo_media_id)) return invalid("Choose a valid display order and image.");
      const before = website(db).dentists[item.id];
      website(db).dentists[item.id] = input.data;
      return commit(data({ id: item.id, name: item.name, is_active: item.is_active, ...input.data }),
        { type: "WebsiteDentist", id: item.id, before: before && { ...before }, after: input.data });
    });
  }),
  http.put(`${route}/insurance-providers/:id`, async ({ params, request }) => {
    const input = insurer.safeParse(await readMockJson(request));
    return admin((db, commit) => {
      const item = db.insuranceProviders.find(row => row.id === Number(params.id));
      if (!item) return mockError(404, "Insurance provider not found.");
      if (!input.success || !hasImage(db, input.data.logo_media_id)) return invalid("Choose a valid display order and image.");
      const before = website(db).insurers[item.id];
      website(db).insurers[item.id] = input.data;
      return commit(data({ id: item.id, name: item.name, is_active: item.is_active, ...input.data }),
        { type: "WebsiteInsurer", id: item.id, before: before && { ...before }, after: input.data });
    });
  }),
  http.get(`${route}/faqs`, () => admin(db => data(website(db).faqs))),
  http.post(`${route}/faqs`, async ({ request }) => {
    const input = faq.safeParse(await readMockJson(request));
    return admin((db, commit) => {
      if (!input.success) return invalid("Enter a question and answer.");
      const list = website(db).faqs;
      const row = { id: Math.max(0, ...list.map(item => item.id)) + 1, display_order: list.length + 1, ...input.data };
      list.push(row);
      return commit(data(row, 201), { type: "WebsiteFaq", id: row.id, action: "created", after: row });
    });
  }),
  http.put(`${route}/faqs/reorder`, async ({ request }) => {
    const input = z.object({ ids: z.array(z.number().int().positive()) }).safeParse(await readMockJson(request));
    return admin((db, commit) => {
      const state = website(db);
      const byId = new Map(state.faqs.map(row => [row.id, row]));
      if (!input.success || input.data.ids.length !== byId.size || new Set(input.data.ids).size !== byId.size
          || input.data.ids.some(id => !byId.has(id))) return invalid("The FAQ list changed. Reload and try again.");
      const previous = state.faqs.map(row => row.id);
      state.faqs = input.data.ids.map((id, index) => ({ ...byId.get(id)!, display_order: index + 1 }));
      return commit(data(state.faqs), { type: "WebsiteFaqOrder", id: 0, before: { ids: previous }, after: { ids: input.data.ids } });
    });
  }),
  http.put(`${route}/faqs/:id`, async ({ params, request }) => {
    const input = faq.safeParse(await readMockJson(request));
    return admin((db, commit) => {
      const row = website(db).faqs.find(item => item.id === Number(params.id));
      if (!row) return mockError(404, "FAQ not found.");
      if (!input.success) return invalid("Enter a question and answer.");
      const before = { ...row };
      Object.assign(row, input.data);
      return commit(data(row), { type: "WebsiteFaq", id: row.id, before, after: { ...row } });
    });
  }),
  http.delete(`${route}/faqs/:id`, ({ params }) => admin((db, commit) => {
    const state = website(db);
    const removed = state.faqs.find(row => row.id === Number(params.id));
    if (!removed) return mockError(404, "FAQ not found.");
    state.faqs = state.faqs.filter(row => row.id !== Number(params.id)).map((row, index) => ({ ...row, display_order: index + 1 }));
    return commit(new HttpResponse(null, { status: 204 }), { type: "WebsiteFaq", id: removed.id, action: "deleted", before: { ...removed } });
  })),
  http.get(`${route}/media`, () => admin(db => data(website(db).media))),
  http.post(`${route}/media`, async ({ request }) => {
    const access = admin(() => new HttpResponse(null, { status: 204 }));
    if (access.status !== 204) return access;
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const alt = altSchema.safeParse(form?.get("alt_text"));
    const dentistId = form?.get("dentist_id");
    if (!(file instanceof File) || !alt.success) return invalid("Choose an image and enter its alt text.");
    let image: Omit<WebsiteMedia, "id">;
    try {
      image = await optimize(file, alt.data);
    } catch (error) {
      return invalid(error instanceof Error && !(error instanceof DOMException) ? error.message : "The file could not be read as an image.");
    }
    return admin((db, commit) => {
      const profile = dentistId === null ? undefined : adminData(db).catalogs.dentists.find(row => String(row.id) === dentistId);
      if (dentistId !== null && !profile) return invalid("Choose a dentist.");
      const state = website(db);
      const list = state.media;
      const row = { id: Math.max(0, ...list.map(item => item.id)) + 1, ...image };
      list.unshift(row);
      if (profile) {
        const { id, specialty, public_bio, show_on_website, website_order } = profile;
        state.dentists[id] = { specialty, public_bio, show_on_website, website_order, photo_media_id: row.id };
      }
      return commit(data(row, 201), { type: "WebsiteMedia", id: row.id, action: "created", after: { original_name: row.original_name, alt_text: row.alt_text } });
    });
  }),
  http.put(`${route}/media/:id`, async ({ params, request }) => {
    const input = z.object({ alt_text: altSchema }).safeParse(await readMockJson(request));
    return admin((db, commit) => {
      const row = website(db).media.find(item => item.id === Number(params.id));
      if (!row) return mockError(404, "Image not found.");
      if (!input.success) return invalid("Enter alt text for the image.");
      const before = { alt_text: row.alt_text };
      row.alt_text = input.data.alt_text;
      return commit(data(row), { type: "WebsiteMedia", id: row.id, before, after: input.data });
    });
  }),
  http.delete(`${route}/media/:id`, ({ params }) => admin((db, commit) => {
    const id = Number(params.id);
    const state = website(db);
    const removed = state.media.find(row => row.id === id);
    if (!removed) return mockError(404, "Image not found.");
    state.media = state.media.filter(row => row.id !== id);
    const { clinic, hero } = state.settings;
    for (const field of ["logo_media_id", "favicon_media_id", "reception_media_id"] as const) {
      if (clinic[field] === id) clinic[field] = null;
    }
    if (hero.image_media_id === id) hero.image_media_id = null;
    for (const row of Object.values(state.dentists)) if (row.photo_media_id === id) row.photo_media_id = null;
    for (const row of Object.values(state.insurers)) if (row.logo_media_id === id) row.logo_media_id = null;
    return commit(new HttpResponse(null, { status: 204 }), { type: "WebsiteMedia", id, action: "deleted", before: { original_name: removed.original_name, alt_text: removed.alt_text } });
  })),
];
