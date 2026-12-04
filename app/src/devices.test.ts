import { describe, expect, it, vi } from 'vitest';

// devices.ts reaches webos/storage for projectorTitle; keep native stores out.
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('expo-secure-store', () => ({}));

import { nearbyDevices, projectorReach, savedDevices, serverTitle } from './devices';

const PC = { ip: '192.168.1.10', port: 17890, token: 't', name: 'Desktop' };
const PROJECTOR = { ip: '192.168.1.50', name: 'Living room', model: 'PF50KS' };

describe('savedDevices', () => {
  it('lists computers, then projectors, with titles and subtitles', () => {
    expect(savedDevices([PC], [PROJECTOR, { ip: '192.168.1.51' }])).toEqual([
      {
        kind: 'pc',
        key: 'pc:192.168.1.10:17890',
        title: 'Desktop',
        subtitle: '192.168.1.10:17890',
        server: PC,
      },
      {
        kind: 'projector',
        key: 'projector:192.168.1.50',
        title: 'Living room',
        subtitle: 'PF50KS · 192.168.1.50',
        projector: PROJECTOR,
      },
      {
        kind: 'projector',
        key: 'projector:192.168.1.51',
        title: 'LG projector',
        subtitle: '192.168.1.51',
        projector: { ip: '192.168.1.51' },
      },
    ]);
  });

  it('falls back to the address for an unnamed computer', () => {
    expect(serverTitle({ ip: '10.0.0.2', port: 1, name: '  ' })).toBe('10.0.0.2:1');
  });
});

describe('nearbyDevices', () => {
  it('leaves out what is already saved', () => {
    const nearby = nearbyDevices(
      [
        { name: 'Desktop', ip: '192.168.1.10', port: 17890 },
        { name: 'Laptop', ip: '192.168.1.11', port: 17890 },
        { name: 'Desktop, other port', ip: '192.168.1.10', port: 17891 },
      ],
      [{ ip: '192.168.1.50' }, { ip: '192.168.1.52', model: 'HU70LS' }],
      [PC],
      [PROJECTOR],
    );
    expect(nearby.map((d) => [d.key, d.title, d.subtitle])).toEqual([
      ['pc:192.168.1.11:17890', 'Laptop', '192.168.1.11:17890'],
      ['pc:192.168.1.10:17891', 'Desktop, other port', '192.168.1.10:17891'],
      ['projector:192.168.1.52', 'HU70LS', '192.168.1.52'],
    ]);
  });
});

describe('projectorReach', () => {
  it('is online when discovery found it, otherwise checking or offline', () => {
    const found = [{ ip: '192.168.1.50' }];
    expect(projectorReach('192.168.1.50', found, false)).toBe('online');
    expect(projectorReach('192.168.1.51', found, true)).toBe('checking');
    expect(projectorReach('192.168.1.51', found, false)).toBe('offline');
  });
});
