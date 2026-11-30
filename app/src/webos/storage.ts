import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { Credentials } from './client';
import { isPrivateIpv4 } from './protocol';

const LIST_KEY = 'remcontrol:projectors';
const KEYCHAIN = { keychainService: 'remcontrol-projector' };

function secretKey(ip: string): string {
  return `webos-${ip}`;
}

/** IPs of paired projectors, most recently used first. */
export async function loadProjectors(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(LIST_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((ip): ip is string => typeof ip === 'string' && isPrivateIpv4(ip));
  } catch {
    return [];
  }
}

export async function loadCredentials(ip: string): Promise<Credentials | null> {
  const raw = await SecureStore.getItemAsync(secretKey(ip), KEYCHAIN);
  if (!raw) return null;
  try {
    const { clientKey, pin } = JSON.parse(raw) as Record<string, unknown>;
    if (typeof clientKey !== 'string' || !clientKey) return null;
    if (pin !== null && typeof pin !== 'string') return null;
    return { clientKey, pin };
  } catch {
    return null;
  }
}

export async function saveProjector(ip: string, credentials: Credentials): Promise<void> {
  await SecureStore.setItemAsync(secretKey(ip), JSON.stringify(credentials), KEYCHAIN);
  const others = (await loadProjectors()).filter((other) => other !== ip);
  await AsyncStorage.setItem(LIST_KEY, JSON.stringify([ip, ...others]));
}

export async function forgetProjector(ip: string): Promise<string[]> {
  await SecureStore.deleteItemAsync(secretKey(ip), KEYCHAIN);
  const next = (await loadProjectors()).filter((other) => other !== ip);
  await AsyncStorage.setItem(LIST_KEY, JSON.stringify(next));
  return next;
}
