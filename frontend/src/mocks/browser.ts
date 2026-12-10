import { setupWorker } from "msw/browser";
import { handlers } from "@/mocks/handlers";
import { bookingHandlers } from "@/mocks/booking-handlers";
import { websiteHandlers } from "@/mocks/website-handlers";

export const worker = setupWorker(...bookingHandlers, ...websiteHandlers, ...handlers);
