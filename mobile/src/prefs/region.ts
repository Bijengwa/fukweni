// A rough guess of the person's country from the phone's own region and time zone settings.
// It is NOT GPS and nothing is sent anywhere. The person can always change the language and the Bible in Settings.
const SWAHILI_REGIONS = new Set(['TZ', 'KE', 'UG', 'RW', 'BI', 'CD']);
const SWAHILI_ZONES = ['Africa/Dar_es_Salaam', 'Africa/Nairobi', 'Africa/Kampala', 'Africa/Kigali', 'Africa/Bujumbura', 'Africa/Lubumbashi'];

export function guessLanguage(): 'sw' | 'en' {
  try {
    const o = Intl.DateTimeFormat().resolvedOptions();
    const [lang, region] = (o.locale ?? '').replace('_', '-').split('-');
    if (lang?.toLowerCase() === 'sw') return 'sw';
    if (region && SWAHILI_REGIONS.has(region.toUpperCase())) return 'sw';
    if (o.timeZone && SWAHILI_ZONES.includes(o.timeZone)) return 'sw';
  } catch {
    /* fall through */
  }
  return 'en';
}
