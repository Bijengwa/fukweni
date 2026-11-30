/**
 * Turn a phone number into E.164 (+255712345678).
 * Accepts Tanzanian local forms (0712 345 678, 712345678, 255712345678)
 * and any international number written with a leading +.
 * Returns null if it is not a valid number.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  const plus = raw.startsWith('+');
  const digits = raw.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) return null;

  // Tanzania: mobile numbers are 9 digits after the country code, starting with 6 or 7.
  let tz: string | null = null;
  if (!plus && digits.length === 10 && digits.startsWith('0')) tz = digits.slice(1);
  else if (!plus && digits.length === 9) tz = digits;
  else if (digits.length === 12 && digits.startsWith('255')) tz = digits.slice(3);
  if (tz !== null) return /^[67]\d{8}$/.test(tz) ? `+255${tz}` : null;

  // Other countries must use the + form. E.164 allows 8 to 15 digits.
  if (plus && digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) return `+${digits}`;
  return null;
}

/** +255712345678 -> +255 7•• ••• 678 (for logs and messages). */
export function maskPhone(phone: string): string {
  if (phone.length < 7) return '•••';
  return `${phone.slice(0, 5)}•• ••• ${phone.slice(-3)}`;
}
