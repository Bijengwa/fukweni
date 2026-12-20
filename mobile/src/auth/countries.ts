// Countries people can sign up from. Must match ALLOWED_COUNTRIES on the backend (same list as the web app).
const ALL: Record<string, { name: string; dial: string; flag: string; example: string }> = {
  TZ: { name: 'Tanzania', dial: '+255', flag: '🇹🇿', example: '7XX XXX XXX' },
  KE: { name: 'Kenya', dial: '+254', flag: '🇰🇪', example: '7XX XXX XXX' },
  UG: { name: 'Uganda', dial: '+256', flag: '🇺🇬', example: '7XX XXX XXX' },
  RW: { name: 'Rwanda', dial: '+250', flag: '🇷🇼', example: '7XX XXX XXX' },
  BI: { name: 'Burundi', dial: '+257', flag: '🇧🇮', example: 'XX XX XX XX' },
};

const allowed = (process.env.EXPO_PUBLIC_ALLOWED_COUNTRIES || 'TZ')
  .split(',')
  .map((c) => c.trim().toUpperCase())
  .filter((c) => c in ALL);

export const COUNTRIES = (allowed.length ? allowed : ['TZ']).map((code) => ({ code, ...ALL[code]! }));

/** Joins the picked country code and the typed number into E.164 (+2557...). */
export function toE164(dial: string, local: string): string {
  const digits = local.replace(/\D/g, '').replace(/^0+/, '');
  return digits ? `${dial}${digits}` : '';
}
