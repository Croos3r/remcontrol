import { describe, expect, it } from 'vitest';
import {
  cleanName,
  isPrivateIpv4,
  normalizeMac,
  parseInputs,
  parseMacs,
  parseModelName,
  parseVolume,
  subscribeMessage,
} from './protocol';

describe('isPrivateIpv4', () => {
  it.each([
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.1',
    '192.168.1.50',
    '169.254.1.1',
  ])('accepts %s', (ip) => {
    expect(isPrivateIpv4(ip)).toBe(true);
  });
  it.each([
    '8.8.8.8',
    '172.32.0.1',
    '192.169.1.1',
    '192.168.1.256',
    '192.168.01.1',
    '192.168.1.1.example.com',
    'localhost',
    '',
    ' 192.168.1.1',
  ])('rejects %j', (ip) => {
    expect(isPrivateIpv4(ip)).toBe(false);
  });
});

describe('parseInputs', () => {
  it('falls back to the id when a label is missing', () => {
    const devices = [{ id: 'HDMI_1', label: 'Console' }, { id: 'HDMI_2' }];
    expect(parseInputs({ devices })).toEqual([
      { id: 'HDMI_1', title: 'Console' },
      { id: 'HDMI_2', title: 'HDMI_2' },
    ]);
  });

  it('returns nothing for an unexpected shape', () => {
    expect(parseInputs({ devices: 'nope' })).toEqual([]);
  });
});

describe('parseVolume', () => {
  it('reads the webOS 4 shape', () => {
    expect(parseVolume({ returnValue: true, volume: 12, muted: false })).toEqual({
      level: 12,
      muted: false,
    });
  });
  it('reads the nested shape of later versions', () => {
    expect(parseVolume({ volumeStatus: { volume: 7, muteStatus: true } })).toEqual({
      level: 7,
      muted: true,
    });
  });
  it.each([{}, { volume: '3' }, { volume: -1 }, { volume: Number.NaN }])('rejects %j', (p) => {
    expect(parseVolume(p)).toBeNull();
  });
});

describe('subscribeMessage', () => {
  it('is a subscribe, not a request', () => {
    expect(JSON.parse(subscribeMessage('sub_1', 'audio/getVolume'))).toEqual({
      id: 'sub_1',
      type: 'subscribe',
      uri: 'ssap://audio/getVolume',
      payload: {},
    });
  });
});

describe('names', () => {
  it('strips control characters and caps the length', () => {
    expect(cleanName(' PF50KS\n\u0000 ')).toBe('PF50KS');
    expect(cleanName('x'.repeat(100))).toHaveLength(64);
    expect(cleanName('\t')).toBeNull();
    expect(cleanName(42)).toBeNull();
  });
  it('reads the model from system info', () => {
    expect(parseModelName({ modelName: 'PF50KS', returnValue: true })).toBe('PF50KS');
    expect(parseModelName({})).toBeNull();
  });
});

describe('MAC addresses', () => {
  it.each([
    ['AA:BB:CC:DD:EE:FF', 'aa:bb:cc:dd:ee:ff'],
    ['aa-bb-cc-dd-ee-f0', 'aa:bb:cc:dd:ee:f0'],
    ['a8b5c2d3e4f5', 'a8:b5:c2:d3:e4:f5'],
  ])('normalizes %s', (raw, mac) => {
    expect(normalizeMac(raw)).toBe(mac);
  });
  it.each([
    '00:00:00:00:00:00',
    'ff:ff:ff:ff:ff:ff',
    '01:00:5e:00:00:01',
    'aa:bb:cc:dd:ee',
    'aa:bb:cc:dd:ee:fg',
    7,
  ])('rejects %j', (raw) => {
    expect(normalizeMac(raw)).toBeNull();
  });
  it('collects wired and Wi-Fi MACs without duplicates', () => {
    expect(
      parseMacs({
        wiredInfo: { macAddress: 'a8:b5:c2:00:00:01' },
        wifiInfo: { macAddress: 'A8:B5:C2:00:00:02' },
      }),
    ).toEqual(['a8:b5:c2:00:00:01', 'a8:b5:c2:00:00:02']);
    expect(parseMacs({ wifiInfo: { macAddress: '00:00:00:00:00:00' } })).toEqual([]);
  });
});
