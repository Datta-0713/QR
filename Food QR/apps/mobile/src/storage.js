import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const SESSION_KEY = 'food-qr-session';
const PREFS_KEY = 'food-qr-prefs';
const isWeb = Platform.OS === 'web';

async function setItem(key, value) {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function getItem(key) {
  if (isWeb) return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  return SecureStore.getItemAsync(key);
}

async function removeItem(key) {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

/** Store the bearer session in expo-secure-store (Keychain / Android Keystore). */
export async function saveSession({ token, staff }) {
  await setItem(SESSION_KEY, JSON.stringify({ token, staff }));
}

export async function loadSession() {
  try {
    const raw = await getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.staff?.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearSession() {
  try {
    await removeItem(SESSION_KEY);
  } catch {
    // Already cleared or storage unavailable — nothing else to do.
  }
}

export async function saveVoicePref(voiceEnabled) {
  try {
    await setItem(PREFS_KEY, JSON.stringify({ voiceEnabled: Boolean(voiceEnabled) }));
  } catch {
    // Preference is non-critical.
  }
}

export async function loadVoicePref() {
  try {
    const raw = await getItem(PREFS_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    return parsed?.voiceEnabled !== false;
  } catch {
    return true;
  }
}
