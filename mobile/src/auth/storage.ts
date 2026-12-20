import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { getRandomBytes } from 'expo-crypto';

/**
 * Tokens live in the phone's secure storage (Keychain on iPhone, Keystore on Android).
 * On the web preview there is no secure storage, so we fall back to localStorage. The real web app uses an HttpOnly cookie instead.
 */
const isWeb = Platform.OS === 'web';

export async function getItem(key: string): Promise<string | null> {
  if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

export async function setItem(key: string, value: string): Promise<void> {
  if (isWeb) return void globalThis.localStorage?.setItem(key, value);
  // Not backed up to the cloud, and only readable while the phone is unlocked.
  await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function deleteItem(key: string): Promise<void> {
  if (isWeb) return void globalThis.localStorage?.removeItem(key);
  await SecureStore.deleteItemAsync(key);
}

const DEVICE_KEY = 'fukweni.device';
let cachedDevice: string | null = null;

/** A random id for this install. It ties a sign-in code to the phone that asked for it. */
export async function deviceId(): Promise<string> {
  if (cachedDevice) return cachedDevice;
  let id = await getItem(DEVICE_KEY);
  if (!id || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) {
    const bytes = getRandomBytes(24);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    id = 'm' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await setItem(DEVICE_KEY, id);
  }
  cachedDevice = id;
  return id;
}
