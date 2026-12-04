import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { Credentials } from './client';
import { cleanName, isPrivateIpv4, normalizeMac } from './protocol';

const LIST_KEY = 'remcontrol:projectors';
const KEYCHAIN = { keychainService: 'remcontrol-projector' };

/** What is remembered about a paired projector besides its secret. */
export interface SavedProjector {
  ip: string;
  /** Name the owner gave it, from discovery. */
  name?: string;
  /** Model, from the projector's system info or discovery. */
  model?: string;
  /** For Wake-on-LAN. */
  macs?: string[];
}

export type ProjectorDetails = Partial<Omit<SavedProjector, 'ip'>>;

/** The name to show for a projector. */
export function projectorTitle(projector: ProjectorDetails): string {
  return projector.name ?? projector.model ?? 'LG projector';
}

function secretKey(ip: string): string {
  return `webos-${ip}`;
}

/** Paired projectors, most recently used first. */
export async function loadProjectors(): Promise<SavedProjector[]> {
  const raw = await AsyncStorage.getItem(LIST_KEY);
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: SavedProjector[] = [];
  for (const item of parsed) {
    const projector = toProjector(item);
    if (projector && !out.some((p) => p.ip === projector.ip)) out.push(projector);
  }
  return out;
}

export async function loadProjector(ip: string): Promise<SavedProjector | null> {
  return (await loadProjectors()).find((p) => p.ip === ip) ?? null;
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

/** Stores the secret and moves the projector to the top of the list. */
export async function saveProjector(
  ip: string,
  credentials: Credentials,
  details: ProjectorDetails = {},
): Promise<void> {
  await mutate(async (list) => {
    await SecureStore.setItemAsync(secretKey(ip), JSON.stringify(credentials), KEYCHAIN);
    const current = list.find((p) => p.ip === ip) ?? { ip };
    return [merge(current, details), ...list.filter((p) => p.ip !== ip)];
  });
}

/** Adds details to a projector already in the list; does nothing otherwise. */
export async function updateProjector(ip: string, details: ProjectorDetails): Promise<void> {
  await mutate((list) => list.map((p) => (p.ip === ip ? merge(p, details) : p)));
}

export async function forgetProjector(ip: string): Promise<SavedProjector[]> {
  return mutate(async (list) => {
    await SecureStore.deleteItemAsync(secretKey(ip), KEYCHAIN);
    return list.filter((p) => p.ip !== ip);
  });
}

// Saves, updates and forgets each read and rewrite the whole list, so they run
// one at a time, in the order called, or one could undo another.
let queue: Promise<unknown> = Promise.resolve();

function mutate(
  change: (list: SavedProjector[]) => SavedProjector[] | Promise<SavedProjector[]>,
): Promise<SavedProjector[]> {
  const next = queue.then(async () => {
    const list = await change(await loadProjectors());
    await AsyncStorage.setItem(LIST_KEY, JSON.stringify(list));
    return list;
  });
  queue = next.catch(() => {});
  return next;
}

/** Details left undefined keep what is stored. */
function merge(projector: SavedProjector, details: ProjectorDetails): SavedProjector {
  const known = Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined));
  return toProjector({ ...projector, ...known }) ?? projector;
}

/** Validates one stored entry. Before 1.5 the list held bare IP strings. */
function toProjector(item: unknown): SavedProjector | null {
  if (typeof item === 'string') return isPrivateIpv4(item) ? { ip: item } : null;
  if (typeof item !== 'object' || item === null) return null;
  const { ip, name, model, macs } = item as Record<string, unknown>;
  if (typeof ip !== 'string' || !isPrivateIpv4(ip)) return null;
  const projector: SavedProjector = { ip };
  const cleanedName = cleanName(name);
  if (cleanedName) projector.name = cleanedName;
  const cleanedModel = cleanName(model);
  if (cleanedModel) projector.model = cleanedModel;
  if (Array.isArray(macs)) {
    const valid = macs.map(normalizeMac).filter((m): m is string => m !== null);
    if (valid.length > 0) projector.macs = [...new Set(valid)];
  }
  return projector;
}
