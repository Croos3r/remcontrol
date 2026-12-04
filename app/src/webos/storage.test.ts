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

import {
  forgetProjector,
  loadCredentials,
  loadProjectors,
  projectorTitle,
  saveProjector,
  updateProjector,
} from './storage';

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
    expect(await loadProjectors()).toEqual([{ ip: '192.168.1.50' }, { ip: '192.168.1.51' }]);
  });

  it('reads the bare IP list that 1.4 wrote', async () => {
    store.set('remcontrol:projectors', '["192.168.1.50","8.8.8.8",3,"192.168.1.50"]');
    expect(await loadProjectors()).toEqual([{ ip: '192.168.1.50' }]);
  });

  it('keeps name, model and MACs across saves, and only overwrites what is given', async () => {
    await saveProjector('192.168.1.50', CREDS, { name: 'Living room', model: 'PF50KS' });
    await updateProjector('192.168.1.50', { macs: ['AA-BB-CC-DD-EE-FF'], name: undefined });
    await saveProjector('192.168.1.50', CREDS, { model: undefined });
    expect(await loadProjectors()).toEqual([
      { ip: '192.168.1.50', name: 'Living room', model: 'PF50KS', macs: ['aa:bb:cc:dd:ee:ff'] },
    ]);
  });

  it('does not let concurrent writes undo each other', async () => {
    await Promise.all([
      saveProjector('192.168.1.50', CREDS),
      saveProjector('192.168.1.51', CREDS),
      updateProjector('192.168.1.50', { model: 'PF50KS' }),
    ]);
    expect(await loadProjectors()).toEqual([
      { ip: '192.168.1.51' },
      { ip: '192.168.1.50', model: 'PF50KS' },
    ]);
  });

  it('drops invalid details from storage', async () => {
    store.set(
      'remcontrol:projectors',
      JSON.stringify([
        { ip: '192.168.1.50', name: '\u0007', model: 7, macs: ['nope', 'ff:ff:ff:ff:ff:ff'] },
      ]),
    );
    expect(await loadProjectors()).toEqual([{ ip: '192.168.1.50' }]);
  });

  it('titles a projector by name, then model', () => {
    expect(projectorTitle({ name: 'Den', model: 'PF50KS' })).toBe('Den');
    expect(projectorTitle({ model: 'PF50KS' })).toBe('PF50KS');
    expect(projectorTitle({})).toBe('LG projector');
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
