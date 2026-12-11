import { apiRequest, isModuleMocked } from "@/api/client";
import type { SingleResponse } from "@/api/types";

export const websiteSections = [
  ["clinic", "Clinic information"], ["hero", "Hero and call to action"],
  ["services", "Services"], ["dentists", "Dentists"], ["insurance", "Insurance partners"],
  ["faq", "FAQ"], ["media", "Media library"], ["privacy", "Privacy and consent"], ["search", "Search settings"],
] as const;
export const websitePageLabels = {
  home: "Home", booking: "Book appointment", booking_received: "Booking received", privacy: "Privacy notice", not_found: "Page not found",
};
export const websiteIcons = ["check", "shield", "plus", "clipboard", "sun", "align", "heart", "layers", "calendar", "clock", "users"] as const;
export type WebsiteIcon = typeof websiteIcons[number];

export interface ClinicContent {
  name: string; tagline: string; phone: string; whatsapp: string; email: string; address: string;
  address_note: string; map: { latitude: number | null; longitude: number | null; directions_url: string };
  social_links: { label: string; url: string }[]; logo_media_id: number | null;
  favicon_media_id: number | null; reception_media_id: number | null;
}
export interface WebsiteHours {
  weekly: { day: number; closed: boolean; opens: string; closes: string }[];
  closed_dates: string[];
}
export interface HeroContent {
  headline: string; intro: string; image_media_id: number | null;
  emergency: { enabled: boolean; text: string };
  highlights: { label: string; icon: WebsiteIcon; enabled: boolean }[];
  cta: { heading: string; body: string };
  booking_steps: { title: string; description: string }[];
  insurance_intro: string;
}
export interface PrivacyContent {
  version: number; body: { heading: string; text: string }[]; consent_text: string;
}
export type SearchSettings = Record<keyof typeof websitePageLabels, { title: string; description: string }>;
export interface WebsiteFaq {
  id: number; question: string; answer: string; is_visible: boolean; display_order: number;
}
export interface WebsiteMedia {
  id: number; original_name: string; url: string; alt_text: string; width: number; height: number;
  size: number; mime_type: string;
}
export interface WebsiteSettings {
  clinic: ClinicContent; hours: WebsiteHours; hero: HeroContent; privacy: PrivacyContent; search_settings: SearchSettings;
}

type Visibility = { show_on_website: boolean; website_order: number };
export type WebsiteService = Visibility & { public_name: string; public_description: string; icon: WebsiteIcon };
export type WebsiteDentist = Visibility & { specialty: string; public_bio: string; photo_media_id: number | null };
export type WebsiteInsurer = Visibility & { logo_media_id: number | null };
type DirectoryRow = { id: number; name: string; is_active: boolean };
export type WebsiteCatalogs = {
  services: (DirectoryRow & WebsiteService)[];
  dentists: (DirectoryRow & WebsiteDentist)[];
  "insurance-providers": (DirectoryRow & WebsiteInsurer)[];
};
export type WebsiteAdminData = WebsiteSettings & { catalogs: WebsiteCatalogs };

export function websitePreviewEnabled() {
  return import.meta.env.DEV && (["auth", "website", "billing"] as const).every(isModuleMocked);
}

export function websiteAdminEnabled() {
  return !isModuleMocked("website") || websitePreviewEnabled();
}

function request<T>(path: string, method: "GET" | "POST" | "PUT" | "DELETE" = "GET", body?: unknown) {
  return apiRequest<T>(`/website${path}`, { module: "website", method, body });
}
export const websiteAdminApi = {
  settings: () => request<SingleResponse<WebsiteAdminData>>("/settings"),
  saveSettings: <K extends keyof WebsiteSettings>(section: K, values: WebsiteSettings[K]) =>
    request<SingleResponse<WebsiteAdminData>>("/settings", "PUT", { section, values }),
  saveCatalog: <K extends keyof WebsiteCatalogs>(catalog: K, id: number, values: WebsiteCatalogs[K][number]) =>
    request<SingleResponse<WebsiteCatalogs[K][number]>>(`/${catalog}/${id}`, "PUT", values),
  faqs: () => request<SingleResponse<WebsiteFaq[]>>("/faqs"),
  saveFaq: (faq: Omit<WebsiteFaq, "id" | "display_order">, id?: number) =>
    request<SingleResponse<WebsiteFaq>>(id ? `/faqs/${id}` : "/faqs", id ? "PUT" : "POST", faq),
  deleteFaq: (id: number) => request<void>(`/faqs/${id}`, "DELETE"),
  reorderFaqs: (ids: number[]) => request<SingleResponse<WebsiteFaq[]>>("/faqs/reorder", "PUT", { ids }),
  media: () => request<SingleResponse<WebsiteMedia[]>>("/media"),
  uploadMedia: (file: File, alt_text: string, dentistId?: number) => {
    const data = new FormData();
    data.set("file", file);
    data.set("alt_text", alt_text);
    if (dentistId !== undefined) data.set("dentist_id", String(dentistId));
    return request<SingleResponse<WebsiteMedia>>("/media", "POST", data);
  },
  editMedia: (id: number, alt_text: string) => request<SingleResponse<WebsiteMedia>>(`/media/${id}`, "PUT", { alt_text }),
  deleteMedia: (id: number) => request<void>(`/media/${id}`, "DELETE"),
};
