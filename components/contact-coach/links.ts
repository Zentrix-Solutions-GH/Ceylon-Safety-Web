/**
 * Link building utilities for contact-coach components (AC4).
 * Pure functions — no React, no side effects.
 */

/** Strip everything except digits from a phone/WhatsApp number string. */
export function stripToDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Build a wa.me link from a WhatsApp number.
 * Returns null when the input is empty/null so callers can guard on null.
 */
export function buildWaLink(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = stripToDigits(value);
  if (!digits) return null;
  return `https://wa.me/${digits}`;
}
