import * as Location from 'expo-location';

import { api, ApiError, errorText } from '@/auth/api';

export type Method = 'gps' | 'self' | 'usher' | 'qr';
export type Mine = { id: string; method: Method; counted: boolean; at: string };
export type ScheduleItem = { weekday: number; name: string; start: string };
export type MyChurch = { id: string; name: string; hasPlace: boolean; service: { id: string; name: string; startedAt: string } | null; mine: Mine | null; schedule: ScheduleItem[] };
export type Now = { consents: { gps: boolean; record: boolean; share: boolean }; needsParent: boolean; isTeen: boolean; churches: MyChurch[] };
export type Service = { id: string; name: string; startedAt: string; endedAt: string | null; gps: number; usher: number; waiting: number };
export type Services = { canRun: boolean; canConfirm: boolean; hasPlace: boolean; open: Service | null; past: Service[] };
export type Person = { userId: string; name: string | null; username: string | null; method: Method; at: string };
export type People = { total: number; people: Person[]; hidden: number; waiting: Person[] };
export type Lang = 'en' | 'sw';

export const getNow = () => api<Now>('/v1/attendance/now');

/** Saves a yes or no, with the policy version the person was shown. */
export async function saveConsents(consents: Partial<Record<'gps_attendance' | 'religious_data' | 'share_attendance_with_leaders', boolean>>) {
  const { policyVersion } = await api<{ policyVersion: string }>('/v1/me/consents');
  await api('/v1/me/consents', { body: { policyVersion, consents } });
}

/** One reading, now. Never watches, never runs in the background, never keeps the result. */
export async function readPlaceOnce(): Promise<{ lat: number; lng: number; accuracy: number; mocked: boolean }> {
  const p = await Location.requestForegroundPermissionsAsync();
  if (!p.granted) throw new ApiError(0, 'location_denied', '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const at = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('slow')), 20_000); }),
    ]);
    return { lat: at.coords.latitude, lng: at.coords.longitude, accuracy: at.coords.accuracy ?? 100_000, mocked: at.mocked ?? false };
  } catch {
    throw new ApiError(0, 'no_signal', '');
  } finally {
    clearTimeout(timer);
  }
}

export async function checkIn(serviceId: string, how: 'gps' | 'self'): Promise<Mine> {
  const body = how === 'gps' ? { method: 'gps', ...(await readPlaceOnce()) } : { method: 'self' };
  return (await api<{ attendance: Mine }>(`/v1/services/${serviceId}/check-in`, { body })).attendance;
}

const MESSAGES: Record<string, [string, string]> = {
  location_denied: ['Location is off for Fukweni. You can still check in without it.', 'Fukweni haina ruhusa ya mahali ulipo. Bado unaweza kujiandikisha bila mahali.'],
  no_signal: ['Your phone could not find its place. Try again, or check in without location.', 'Simu yako haikuweza kupata mahali ilipo. Jaribu tena, au jiandikishe bila mahali.'],
  weak_signal: ['The location signal is weak. Go near a window or outside and try again.', 'Mawimbi ya mahali ni dhaifu. Sogea karibu na dirisha au nje, kisha jaribu tena.'],
  outside: ['You do not seem to be at church yet. Try again when you arrive.', 'Inaonekana bado hujafika kanisani. Jaribu tena ukifika.'],
  no_place: ['This church has not set its place yet. Check in without location.', 'Kanisa hili bado halijaweka mahali pake. Jiandikishe bila mahali.'],
  fake_location: ['Your phone is using a made-up location. Turn that off, or ask an usher.', 'Simu yako inatumia mahali pa uongo. Zima hilo, au muone mhudumu.'],
  service_ended: ['This service has ended.', 'Ibada hii imekwisha.'],
  parent_required: ['Your parent or guardian must say yes first, in their own Fukweni account.', 'Mzazi au mlezi wako lazima akubali kwanza, kwenye akaunti yake ya Fukweni.'],
  not_yourself: ['Another usher must confirm you.', 'Mhudumu mwingine lazima akuthibitishe.'],
  already_running: ['A service is already running.', 'Ibada tayari inaendelea.'],
  not_running: ['This service has already ended.', 'Ibada hii tayari imekwisha.'],
};
export const codeOf = (err: unknown) => (err instanceof ApiError ? err.code : '');
export function messageOf(err: unknown, lang: Lang): string {
  const m = MESSAGES[codeOf(err)];
  return m ? m[lang === 'sw' ? 1 : 0] : errorText(err);
}

// ---- words for times ----
const DAY = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], sw: ['Jpl', 'Jtt', 'Jnn', 'Jtn', 'Alh', 'Ijm', 'Jms'] };
const MONTH = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], sw: ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ago', 'Sep', 'Okt', 'Nov', 'Des'] };

export function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export function dayOf(iso: string, lang: Lang): string {
  const d = new Date(iso);
  return `${DAY[lang][d.getDay()]} ${d.getDate()} ${MONTH[lang][d.getMonth()]}`;
}
export function lasted(from: string, to: number, lang: Lang): string {
  const min = Math.max(0, Math.floor((to - new Date(from).getTime()) / 60_000));
  const h = Math.floor(min / 60);
  if (lang === 'sw') return h ? `saa ${h} dk ${min % 60}` : `dakika ${min}`;
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}
/** The next weekly service from now, or null when the church has no timetable. */
export function nextService(schedule: ScheduleItem[], lang: Lang, now = new Date()): string | null {
  let best: { mins: number; item: ScheduleItem } | null = null;
  for (const item of schedule) {
    const [h = 0, m = 0] = item.start.split(':').map(Number);
    let mins = ((item.weekday - now.getDay() + 7) % 7) * 1440 + h * 60 + m - (now.getHours() * 60 + now.getMinutes());
    if (mins < 0) mins += 7 * 1440;
    if (!best || mins < best.mins) best = { mins, item };
  }
  return best ? `${DAY[lang][best.item.weekday]} ${best.item.start} · ${best.item.name}` : null;
}
