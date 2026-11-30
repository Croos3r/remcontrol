import { describe, expect, it } from 'vitest';
import { isPrivateIpv4, parseInputs } from './protocol';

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
