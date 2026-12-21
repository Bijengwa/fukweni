import { AsYouType, getCountries, getCountryCallingCode, getExampleNumber, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/mobile';
import examples from 'libphonenumber-js/mobile/examples';

// Phone countries. Every country is listed so the picker works anywhere, but only the countries the backend
// accepts (ALLOWED_COUNTRIES there, EXPO_PUBLIC_ALLOWED_COUNTRIES here: keep both the same) can be chosen.
// The backend checks the number again; this file only helps people type it right.

const NAMES: Record<string, string> = {
  AC: 'Ascension Island', AD: 'Andorra', AE: 'United Arab Emirates', AF: 'Afghanistan', AG: 'Antigua & Barbuda', AI: 'Anguilla', AL: 'Albania', AM: 'Armenia', AO: 'Angola', AR: 'Argentina', AS: 'American Samoa', AT: 'Austria', AU: 'Australia', AW: 'Aruba', AX: 'Åland Islands', AZ: 'Azerbaijan',
  BA: 'Bosnia & Herzegovina', BB: 'Barbados', BD: 'Bangladesh', BE: 'Belgium', BF: 'Burkina Faso', BG: 'Bulgaria', BH: 'Bahrain', BI: 'Burundi', BJ: 'Benin', BL: 'St. Barthélemy', BM: 'Bermuda', BN: 'Brunei', BO: 'Bolivia', BQ: 'Caribbean Netherlands', BR: 'Brazil', BS: 'Bahamas', BT: 'Bhutan', BW: 'Botswana', BY: 'Belarus', BZ: 'Belize',
  CA: 'Canada', CC: 'Cocos (Keeling) Islands', CD: 'DR Congo', CF: 'Central African Republic', CG: 'Congo - Brazzaville', CH: 'Switzerland', CI: 'Côte d’Ivoire', CK: 'Cook Islands', CL: 'Chile', CM: 'Cameroon', CN: 'China', CO: 'Colombia', CR: 'Costa Rica', CU: 'Cuba', CV: 'Cape Verde', CW: 'Curaçao', CX: 'Christmas Island', CY: 'Cyprus', CZ: 'Czechia',
  DE: 'Germany', DJ: 'Djibouti', DK: 'Denmark', DM: 'Dominica', DO: 'Dominican Republic', DZ: 'Algeria', EC: 'Ecuador', EE: 'Estonia', EG: 'Egypt', EH: 'Western Sahara', ER: 'Eritrea', ES: 'Spain', ET: 'Ethiopia',
  FI: 'Finland', FJ: 'Fiji', FK: 'Falkland Islands', FM: 'Micronesia', FO: 'Faroe Islands', FR: 'France', GA: 'Gabon', GB: 'United Kingdom', GD: 'Grenada', GE: 'Georgia', GF: 'French Guiana', GG: 'Guernsey', GH: 'Ghana', GI: 'Gibraltar', GL: 'Greenland', GM: 'Gambia', GN: 'Guinea', GP: 'Guadeloupe', GQ: 'Equatorial Guinea', GR: 'Greece', GT: 'Guatemala', GU: 'Guam', GW: 'Guinea-Bissau', GY: 'Guyana',
  HK: 'Hong Kong', HN: 'Honduras', HR: 'Croatia', HT: 'Haiti', HU: 'Hungary', ID: 'Indonesia', IE: 'Ireland', IL: 'Israel', IM: 'Isle of Man', IN: 'India', IO: 'British Indian Ocean Territory', IQ: 'Iraq', IR: 'Iran', IS: 'Iceland', IT: 'Italy',
  JE: 'Jersey', JM: 'Jamaica', JO: 'Jordan', JP: 'Japan', KE: 'Kenya', KG: 'Kyrgyzstan', KH: 'Cambodia', KI: 'Kiribati', KM: 'Comoros', KN: 'St. Kitts & Nevis', KP: 'North Korea', KR: 'South Korea', KW: 'Kuwait', KY: 'Cayman Islands', KZ: 'Kazakhstan',
  LA: 'Laos', LB: 'Lebanon', LC: 'St. Lucia', LI: 'Liechtenstein', LK: 'Sri Lanka', LR: 'Liberia', LS: 'Lesotho', LT: 'Lithuania', LU: 'Luxembourg', LV: 'Latvia', LY: 'Libya',
  MA: 'Morocco', MC: 'Monaco', MD: 'Moldova', ME: 'Montenegro', MF: 'St. Martin', MG: 'Madagascar', MH: 'Marshall Islands', MK: 'North Macedonia', ML: 'Mali', MM: 'Myanmar', MN: 'Mongolia', MO: 'Macao', MP: 'Northern Mariana Islands', MQ: 'Martinique', MR: 'Mauritania', MS: 'Montserrat', MT: 'Malta', MU: 'Mauritius', MV: 'Maldives', MW: 'Malawi', MX: 'Mexico', MY: 'Malaysia', MZ: 'Mozambique',
  NA: 'Namibia', NC: 'New Caledonia', NE: 'Niger', NF: 'Norfolk Island', NG: 'Nigeria', NI: 'Nicaragua', NL: 'Netherlands', NO: 'Norway', NP: 'Nepal', NR: 'Nauru', NU: 'Niue', NZ: 'New Zealand', OM: 'Oman',
  PA: 'Panama', PE: 'Peru', PF: 'French Polynesia', PG: 'Papua New Guinea', PH: 'Philippines', PK: 'Pakistan', PL: 'Poland', PM: 'St. Pierre & Miquelon', PR: 'Puerto Rico', PS: 'Palestine', PT: 'Portugal', PW: 'Palau', PY: 'Paraguay', QA: 'Qatar',
  RE: 'Réunion', RO: 'Romania', RS: 'Serbia', RU: 'Russia', RW: 'Rwanda', SA: 'Saudi Arabia', SB: 'Solomon Islands', SC: 'Seychelles', SD: 'Sudan', SE: 'Sweden', SG: 'Singapore', SH: 'St. Helena', SI: 'Slovenia', SJ: 'Svalbard & Jan Mayen', SK: 'Slovakia', SL: 'Sierra Leone', SM: 'San Marino', SN: 'Senegal', SO: 'Somalia', SR: 'Suriname', SS: 'South Sudan', ST: 'São Tomé & Príncipe', SV: 'El Salvador', SX: 'Sint Maarten', SY: 'Syria', SZ: 'Eswatini',
  TA: 'Tristan da Cunha', TC: 'Turks & Caicos Islands', TD: 'Chad', TG: 'Togo', TH: 'Thailand', TJ: 'Tajikistan', TK: 'Tokelau', TL: 'Timor-Leste', TM: 'Turkmenistan', TN: 'Tunisia', TO: 'Tonga', TR: 'Türkiye', TT: 'Trinidad & Tobago', TV: 'Tuvalu', TW: 'Taiwan', TZ: 'Tanzania',
  UA: 'Ukraine', UG: 'Uganda', US: 'United States', UY: 'Uruguay', UZ: 'Uzbekistan', VA: 'Vatican City', VC: 'St. Vincent & Grenadines', VE: 'Venezuela', VG: 'British Virgin Islands', VI: 'U.S. Virgin Islands', VN: 'Vietnam', VU: 'Vanuatu', WF: 'Wallis & Futuna', WS: 'Samoa', XK: 'Kosovo', YE: 'Yemen', YT: 'Mayotte', ZA: 'South Africa', ZM: 'Zambia', ZW: 'Zimbabwe',
};

export type Country = { code: string; name: string; dial: string; flag: string; example: string; allowed: boolean };

const flagOf = (code: string) => (/^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...code.split('').map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

/** "712 345 678": how a local number looks in this country, without the leading 0. */
function exampleOf(code: CountryCode): string {
  const n = getExampleNumber(code, examples);
  if (!n) return '';
  return n.formatInternational().slice(`+${n.countryCallingCode}`.length).trim();
}

const allowedCodes = (process.env.EXPO_PUBLIC_ALLOWED_COUNTRIES || 'TZ')
  .split(',')
  .map((c) => c.trim().toUpperCase())
  .filter(Boolean);

/** Every country with a calling code, A to Z, the allowed ones marked. */
export const WORLD: Country[] = getCountries()
  .map((code) => ({ code, name: NAMES[code] ?? code, dial: `+${getCountryCallingCode(code)}`, flag: flagOf(code), example: exampleOf(code), allowed: allowedCodes.includes(code) }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** The countries people can use now. Tanzania first when it is allowed. */
export const COUNTRIES: Country[] = (() => {
  const list = WORLD.filter((c) => c.allowed);
  const fallback = WORLD.find((c) => c.code === 'TZ')!;
  if (!list.length) return [{ ...fallback, allowed: true }];
  return [...list.filter((c) => c.code === 'TZ'), ...list.filter((c) => c.code !== 'TZ')];
})();

export const countryByCode = (code?: string | null): Country => WORLD.find((c) => c.code === code) ?? COUNTRIES[0]!;

/** Joins the picked country code and the typed number into E.164 (+2557...). */
export function toE164(dial: string, local: string): string {
  const digits = local.replace(/\D/g, '').replace(/^0+/, '');
  return digits ? `${dial}${digits}` : '';
}

/** Formats a local number as it is typed ("712345678" becomes "712 345 678"). Not strict: people can type freely. */
export function formatLocal(country: Country, input: string): string {
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  const full = new AsYouType(country.code as CountryCode).input(`${country.dial}${digits.replace(/^0+/, '')}`);
  return full.startsWith(country.dial) ? full.slice(country.dial.length).trim() : digits;
}

export type PhoneCheck = { ok: true; e164: string; pretty: string } | { ok: false; reason: 'empty' | 'short' | 'invalid' | 'country' };

/** Checks a local number against the chosen country's rules (mobile numbers only). */
export function checkLocal(country: Country, local: string): PhoneCheck {
  const digits = local.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return { ok: false, reason: 'empty' };
  if (!country.allowed) return { ok: false, reason: 'country' };
  const parsed = parsePhoneNumberFromString(`${country.dial}${digits}`, country.code as CountryCode);
  if (!parsed || !parsed.isValid() || parsed.country !== country.code) {
    const n = country.example.replace(/\D/g, '').length;
    return { ok: false, reason: n && digits.length < n ? 'short' : 'invalid' };
  }
  return { ok: true, e164: parsed.number, pretty: parsed.formatInternational() };
}

/** A full number pasted into the local box ("+254 712..."): the country it belongs to and the local part. */
export function splitInternational(input: string): { country: Country; local: string } | null {
  if (!input.trim().startsWith('+')) return null;
  const parsed = parsePhoneNumberFromString(input.trim());
  if (!parsed?.country) return null;
  return { country: countryByCode(parsed.country), local: parsed.nationalNumber };
}

/** Search by name, calling code or ISO code. */
export function searchCountries(list: Country[], query: string): Country[] {
  const q = query.trim().toLowerCase().replace(/^\+/, '');
  if (!q) return list;
  return list.filter((c) => c.name.toLowerCase().includes(q) || c.dial.slice(1).startsWith(q) || c.code.toLowerCase() === q);
}
