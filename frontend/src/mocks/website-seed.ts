import type { WebsiteDentist, WebsiteFaq, WebsiteInsurer, WebsiteMedia, WebsiteService, WebsiteSettings } from "@/api/website-admin";

export interface WebsiteMockData {
  settings: WebsiteSettings;
  services: Record<number, WebsiteService>;
  dentists: Record<number, WebsiteDentist>;
  insurers: Record<number, WebsiteInsurer>;
  faqs: WebsiteFaq[];
  media: WebsiteMedia[];
}

export function seedWebsite(): WebsiteMockData {
  return {
    services: {}, dentists: {}, insurers: {}, media: [],
    settings: {
      clinic: {
        name: "Trust Dental", tagline: "Gentle, reliable dental care for the whole family.",
        phone: "+256 772 123 456", whatsapp: "", email: "info@trustdental.example",
        address: "Plot 24, Kampala Road, Kampala", address_note: "",
        map: { latitude: null, longitude: null, directions_url: "https://www.google.com/maps/dir/?api=1&destination=Plot%2024%2C%20Kampala%20Road%2C%20Kampala" },
        social_links: [], logo_media_id: null, favicon_media_id: null, reception_media_id: null,
      },
      hours: {
        weekly: [1, 2, 3, 4, 5, 6, 0].map(day => ({
          day, closed: day === 0, opens: day === 6 ? "09:00" : "08:00", closes: day === 6 ? "13:00" : "17:00",
        })),
        closed_dates: [],
      },
      hero: {
        headline: "Gentle, reliable dental care for the whole family.",
        intro: "Trust Dental cares for children, teens and adults in Kampala.", image_media_id: null,
        emergency: { enabled: true, text: "Dental emergency? Call now" },
        highlights: [
          { label: "All ages welcome", icon: "users", enabled: true },
          { label: "Request online in minutes", icon: "calendar", enabled: true },
          { label: "Open six days a week", icon: "clock", enabled: true },
          { label: "Clear costs before treatment", icon: "clipboard", enabled: true },
        ],
        cta: { heading: "Ready to schedule your visit?", body: "See your booking options or call us during clinic hours." },
        booking_steps: [
          { title: "Send a request", description: "Choose a service and preferred time." },
          { title: "We confirm by SMS or phone", description: "Reception checks the schedule and contacts you." },
          { title: "Visit us", description: "Come to the clinic at your confirmed time." },
        ],
        insurance_intro: "Not sure if your plan is covered? Call us and we will check before your visit.",
      },
      privacy: {
        version: 1,
        body: [
          { heading: "What we collect", text: "We collect contact details, appointment preferences and the information you choose to supply." },
          { heading: "How we use it", text: "Authorized clinic staff use your request details to arrange your appointment." },
          { heading: "How long we keep it", text: "Declined, spam and expired requests are kept for up to 90 days by default." },
          { heading: "Your information", text: "Contact the clinic to ask about access or deletion." },
        ],
        consent_text: "I agree to Trust Dental contacting me about this request.",
      },
      search_settings: {
        home: { title: "Trust Dental | Family dental care in Kampala", description: "Explore Trust Dental’s services, dentists, clinic hours and appointments." },
        booking: { title: "Book an appointment | Trust Dental", description: "Request a dental appointment with Trust Dental in Kampala." },
        booking_received: { title: "Booking request received | Trust Dental", description: "Your booking request has been received." },
        privacy: { title: "Privacy notice | Trust Dental", description: "Read how Trust Dental handles your booking information." },
        not_found: { title: "Page not found | Trust Dental", description: "Return to the Trust Dental website." },
      },
    },
    faqs: [
      ["How do I book an appointment?", "Send an appointment request or call reception."],
      ["What should I bring to my first visit?", "Bring relevant records and ask reception about insurance documents."],
      ["Do you treat children?", "Yes. We offer check-ups and preventive dental care for children."],
      ["How do I pay and do you accept insurance?", "Ask reception about payment options and coverage."],
      ["What should I do in a dental emergency?", "Call the clinic and speak to reception."],
    ].map(([question, answer], index) => ({ id: index + 1, question, answer, is_visible: true, display_order: index + 1 })),
  };
}
