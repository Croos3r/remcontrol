import { requireOptionalNativeModule } from 'expo';
import { cleanName, isPrivateIpv4, normalizeMac } from './protocol';

type Subscription = { remove(): void };

interface ProjectorLanModule {
  discover(timeoutMs: number): Promise<{ ip: string; name: string | null; model: string | null }[]>;
  wake(macs: string[]): Promise<void>;
  setVolumeKeysEnabled(enabled: boolean): void;
  addListener(event: 'onVolumeKey', cb: (e: { direction: 'up' | 'down' }) => void): Subscription;
}

// Null on iOS and in dev builds made before this module was added.
const native = requireOptionalNativeModule<ProjectorLanModule>('ProjectorLan');

export const lanAvailable = native !== null;

export interface FoundProjector {
  ip: string;
  name?: string;
  model?: string;
}

const DISCOVER_MS = 3000;

/** webOS devices that answered an SSDP search, local addresses only. */
export async function discoverProjectors(): Promise<FoundProjector[]> {
  if (!native) return [];
  const found: FoundProjector[] = [];
  for (const device of await native.discover(DISCOVER_MS)) {
    if (!isPrivateIpv4(device.ip) || found.some((f) => f.ip === device.ip)) continue;
    const projector: FoundProjector = { ip: device.ip };
    const name = cleanName(device.name);
    const model = cleanName(device.model);
    if (name) projector.name = name;
    if (model) projector.model = model;
    found.push(projector);
  }
  return found;
}

/** Sends Wake-on-LAN packets to every given MAC. */
export async function wakeProjector(macs: string[]): Promise<void> {
  const valid = macs.map(normalizeMac).filter((m): m is string => m !== null);
  if (!native || valid.length === 0) throw new Error('Wake-on-LAN is unavailable');
  await native.wake(valid);
}

/** Takes over the phone's volume keys until the returned function is called. */
export function captureVolumeKeys(onPress: (direction: 'up' | 'down') => void): () => void {
  if (!native) return () => {};
  const subscription = native.addListener('onVolumeKey', (e) => onPress(e.direction));
  native.setVolumeKeysEnabled(true);
  return () => {
    native.setVolumeKeysEnabled(false);
    subscription.remove();
  };
}
