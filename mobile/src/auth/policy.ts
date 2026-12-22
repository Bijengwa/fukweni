export const CONSENTS = [
  { key: 'terms', label: 'I accept the Terms', description: 'The rules for using Fukweni.', required: true, teen: true },
  { key: 'privacy', label: 'I accept the Privacy Policy', description: 'How we use and protect your data.', required: true, teen: true },
  { key: 'religious_data', label: 'Save my church and faith details', description: 'Needed to join churches and to save which services you came to. Faith is sensitive data; we only use it for church features.', required: false, teen: false },
  { key: 'gps_attendance', label: 'Use my location for church attendance', description: 'Read once when you tap Check in, then forgotten. Never in the background. You can turn this off at any time.', required: false, teen: false },
  { key: 'share_attendance_with_leaders', label: 'Show my attendance to my church leaders', description: 'Leaders of churches you join can see your name at services you came to. If off, they only see a number.', required: false, teen: false },
  { key: 'marketing', label: 'Send me news from Fukweni', description: 'Occasional SMS about new features. Never for under-18s.', required: false, teen: false },
] as const;

export const TERMS_URL = 'https://fukweni.com/terms';
export const PRIVACY_URL = 'https://fukweni.com/privacy';

export function ageFrom(iso: string): number {
  const d = new Date(iso + 'T00:00:00Z');
  const n = new Date();
  let age = n.getUTCFullYear() - d.getUTCFullYear();
  const m = n.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && n.getUTCDate() < d.getUTCDate())) age -= 1;
  return age;
}
