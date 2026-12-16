/**
 * Strict Ugandan phone number validation.
 * - Rejects letters and invalid symbols (e.g. "+256 UYIOOOWOORRRR").
 * - Accepts local 10-digit numbers starting with 02, 03, 04, or 07 (e.g. "0784136204", "0784 136 204").
 * - Accepts international numbers with +256 (or 256) followed by 9 digits starting with 2, 3, 4, or 7
 *   (e.g. "+256 784 136 204", "+256784136204").
 */
export const UGANDA_PHONE_ERROR =
  "Enter a valid Ugandan phone number (e.g. 0784 136 204 or +256 784 136 204).";

export function isValidUgandaPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (!/^\+?[\d\s()-]+$/.test(trimmed)) return false;

  const digits = trimmed.replace(/\D/g, "");
  return /^0[2347]\d{8}$/.test(digits) || /^256[2347]\d{8}$/.test(digits);
}

/**
 * Normalizes a valid Ugandan phone number (07xx, 2567xx, +256 7xx) to +256XXXXXXXXX.
 * Returns the trimmed input unchanged if invalid so validation can surface an error.
 */
export function normalizeUgandaPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!isValidUgandaPhone(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 10) {
    return `+256${digits.slice(1)}`;
  }
  return `+${digits}`;
}
