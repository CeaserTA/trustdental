import localSite from './site.json';

type OptionalText = string | null;

export type WeeklyHours = { day: number; closed?: boolean; opens?: string; closes?: string };

export type SiteMap = {
  latitude?: number | null;
  longitude?: number | null;
  directions_url?: OptionalText;
};

export type InsurancePartner = {
  id: number;
  name: string;
  logo_url: OptionalText;
  order: number;
};

export type SectionImage = { url?: OptionalText; alt?: OptionalText };

export type SitePage = 'home' | 'booking' | 'booking_received' | 'privacy' | 'not_found';

export type SiteContent = {
  clinic: {
    name?: OptionalText;
    tagline?: OptionalText;
    phone?: OptionalText;
    email?: OptionalText;
    whatsapp?: OptionalText;
    address?: OptionalText;
    address_note?: OptionalText;
    map?: SiteMap | null;
    logo_url?: OptionalText;
    logo_alt?: OptionalText;
    favicon_url?: OptionalText;
    reception_image_url?: OptionalText;
    reception_image_alt?: OptionalText;
    social_links?: { label: string; url: string }[];
  };
  hours?: { weekly?: WeeklyHours[]; closed_dates?: string[] };
  hero?: {
    headline?: OptionalText;
    intro?: OptionalText;
    image_url?: OptionalText;
    image_alt?: OptionalText;
    second_image_url?: OptionalText;
    second_image_alt?: OptionalText;
    badge_text?: OptionalText;
    emergency?: { enabled: boolean; text?: OptionalText };
    highlights?: { label: string; icon?: OptionalText; enabled: boolean }[];
  };
  photo_credits?: { label: string; author: string; source_url: string; license: string; license_url: string }[];
  services?: {
    id: number;
    name: string;
    public_description?: OptionalText;
    icon?: OptionalText;
    website_order: number;
  }[];
  booking_steps?: { title?: OptionalText; description?: OptionalText }[];
  dentists?: {
    id: number;
    name: string;
    specialty?: OptionalText;
    public_bio?: OptionalText;
    photo_url?: OptionalText;
    photo_alt?: OptionalText;
    display_order: number;
  }[];
  insurance?: { intro?: OptionalText };
  insurance_partners?: InsurancePartner[];
  faqs?: { question: string; answer: string; display_order: number }[];
  cta?: { heading?: OptionalText; body?: OptionalText };
  privacy_notice?: {
    version?: number;
    body?: { heading?: OptionalText; text: string }[];
  };
  consent?: { version: number; text: string };
  search_settings?: Partial<Record<SitePage, { title?: OptionalText; description?: OptionalText }>>;
};

// The source is local in W1. Page components consume only the public content shape.
export function getSite(): SiteContent {
  return localSite;
}
