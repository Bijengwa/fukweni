import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';

/** Returns the number in E.164 form, or null if it is not a valid mobile number in an allowed country. */
export function normalizePhone(input: string, allowedCountries: string[]): string | null {
  const parsed = parsePhoneNumberFromString(input.trim(), 'TZ' as CountryCode);
  if (!parsed || !parsed.isValid() || !parsed.country) return null;
  if (!allowedCountries.includes(parsed.country)) return null;
  const type = parsed.getType();
  if (type !== 'MOBILE' && type !== 'FIXED_LINE_OR_MOBILE') return null;
  return parsed.number;
}
