import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
const secure = new Map<string, string>();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      store.set(key, value);
    },
  },
}));

vi.mock('expo-secure-store', () => ({
  setItemAsync: async (key: string, value: string) => {
    // Same rule as the native module, which rejects ":" among others.
    if (!/^[\w.-]+$/.test(key)) throw new Error(`invalid key ${key}`);
    secure.set(key, value);
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  deleteItemAsync: async (key: string) => {
    secure.delete(key);
  },
}));

import { forgetProjector, loadCredentials, loadProjectors, saveProjector } from './storage';

const CREDS = { clientKey: 'secret-key', pin: 'ab'.repeat(32) };

describe('projector storage', () => {
  beforeEach(() => {
    store.clear();
    secure.clear();
  });

  it('round-trips credentials and keeps the key out of AsyncStorage', async () => {
    await saveProjector('192.168.1.50', CREDS);
    expect(await loadCredentials('192.168.1.50')).toEqual(CREDS);
    expect([...store.values()].join()).not.toContain('secret-key');
  });

  it('lists the most recently saved first, without duplicates', async () => {
    await saveProjector('192.168.1.50', CREDS);
    await saveProjector('192.168.1.51', CREDS);
    await saveProjector('192.168.1.50', CREDS);
    expect(await loadProjectors()).toEqual(['192.168.1.50', '192.168.1.51']);
  });

  it('forgets both the entry and its secret', async () => {
    await saveProjector('192.168.1.50', CREDS);
    expect(await forgetProjector('192.168.1.50')).toEqual([]);
    expect(secure.size).toBe(0);
  });

  it('treats corrupt data as absent', async () => {
    store.set('remcontrol:projectors', '{"a":1}');
    secure.set('webos-192.168.1.50', '{"clientKey":"k"}');
    expect(await loadProjectors()).toEqual([]);
    expect(await loadCredentials('192.168.1.50')).toBeNull();
  });
});
