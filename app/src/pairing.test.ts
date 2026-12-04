import { describe, expect, it } from 'vitest';
import { parsePairingCode } from './pairing';

describe('parsePairingCode', () => {
  it('reads the server QR payload', () => {
    expect(
      parsePairingCode('{"ip":"192.168.1.10","port":17890,"token":"abc","name":"Desktop"}'),
    ).toEqual({ ip: '192.168.1.10', port: 17890, token: 'abc', name: 'Desktop' });
  });

  it('ignores a name of the wrong type', () => {
    expect(parsePairingCode('{"ip":"10.0.0.2","port":1,"token":"t","name":5}')).toEqual({
      ip: '10.0.0.2',
      port: 1,
      token: 't',
      name: undefined,
    });
  });

  it.each([
    'https://example.com',
    'null',
    '[]',
    '{"ip":"10.0.0.2","port":"17890","token":"t"}',
    '{"ip":"10.0.0.2","port":17890}',
  ])('rejects %j', (data) => {
    expect(parsePairingCode(data)).toBeNull();
  });
});
