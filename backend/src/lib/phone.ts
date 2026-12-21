import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';

/** Returns the number in E.164 form, or null if it is not a valid mobile number in an allowed country. */
export function normalizePhone(input: string, allowedCountries: string[]): string | null {
  const r = checkPhone(input, allowedCountries);
  return r.ok ? r.e164 : null;
}

/** Like normalizePhone, but says what is wrong so the app can show a helpful message. */
export function checkPhone(input: string, allowedCountries: string[]): { ok: true; e164: string } | { ok: false; reason: 'invalid' | 'not_mobile' | 'country' } {
  const parsed = parsePhoneNumberFromString(input.trim(), 'TZ' as CountryCode);
  if (!parsed || !parsed.isValid() || !parsed.country) return { ok: false, reason: 'invalid' };
  if (!allowedCountries.includes(parsed.country)) return { ok: false, reason: 'country' };
  const type = parsed.getType();
  if (type !== 'MOBILE' && type !== 'FIXED_LINE_OR_MOBILE') return { ok: false, reason: 'not_mobile' };
  return { ok: true, e164: parsed.number };
}

/** For showing a person their own number: country, calling code and the local part with all but the last 3 digits hidden. */
export function phoneForDisplay(e164: string): { country: string | null; dial: string; masked: string } {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return { country: null, dial: '', masked: `•••${e164.slice(-3)}` };
  const dial = `+${parsed.countryCallingCode}`;
  const local = parsed.formatInternational().slice(dial.length).trim();
  let keep = 3;
  const masked = local
    .split('')
    .reverse()
    .map((ch) => (/\d/.test(ch) ? (keep-- > 0 ? ch : '•') : ch))
    .reverse()
    .join('');
  return { country: parsed.country ?? null, dial, masked };
}
