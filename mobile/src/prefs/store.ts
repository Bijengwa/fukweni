import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

// Choices kept on this phone only. Nothing here is sent to our servers.
export type ThemePref = 'system' | 'light' | 'dark';
export type Prefs = {
  theme: ThemePref; // "system" follows the phone
  notifChurch: boolean;
  notifSermons: boolean;
  notifPrayer: boolean;
  autoAttendance: boolean; // GPS attendance is not built yet. Off until the person turns it on.
  showAttendance: boolean; // show my attendance to my church's leaders. Off until the person turns it on.
};
export const DEFAULT_PREFS: Prefs = { theme: 'system', notifChurch: true, notifSermons: true, notifPrayer: true, autoAttendance: false, showAttendance: false };

const KEY = 'fukweni.prefs.v1';
let cache: Prefs = { ...DEFAULT_PREFS };
let loaded = false;
const listeners = new Set<(p: Prefs) => void>();

const ready = AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (raw) cache = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) };
  })
  .catch(() => undefined)
  .finally(() => {
    loaded = true;
    listeners.forEach((fn) => fn(cache));
  });
void ready;

export function getPrefs(): Prefs {
  return cache;
}

export async function setPrefs(patch: Partial<Prefs>): Promise<void> {
  cache = { ...cache, ...patch };
  listeners.forEach((fn) => fn(cache));
  await AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch(() => undefined);
}

export function usePrefs(): { prefs: Prefs; loaded: boolean; set: (patch: Partial<Prefs>) => Promise<void> } {
  const [prefs, setState] = useState<Prefs>(cache);
  useEffect(() => {
    setState(cache);
    listeners.add(setState);
    return () => void listeners.delete(setState);
  }, []);
  return { prefs, loaded, set: setPrefs };
}
