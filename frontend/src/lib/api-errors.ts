import { ApiError } from "@/api/client";

/**
 * Converts API and network errors into clear, plain-language messages
 * for clinic staff (401, 403, 409, 422, 429, and unexpected errors).
 */
export function getPlainErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ApiError) {
    const rawMsg = error.payload?.message?.trim();
    if (rawMsg && rawMsg.length > 0) {
      return rawMsg;
    }
    switch (error.status) {
      case 401:
        return "Your session has expired. Please sign in again.";
      case 403:
        return "You do not have permission to perform this action.";
      case 404:
        return "The requested record could not be found.";
      case 409:
        return "This action conflicts with an existing clinic record.";
      case 422:
        return "Please check the highlighted fields and try again.";
      case 429:
        return "Too many attempts. Please wait a few minutes before trying again.";
      default:
        return fallback;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function getFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.errors) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [field, messages] of Object.entries(error.errors)) {
    if (Array.isArray(messages) && messages.length > 0) {
      result[field] = messages[0];
    }
  }
  return result;
}
