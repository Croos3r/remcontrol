import type { ServerInfo } from './types';

/** Reads the JSON in a server's pairing QR code, or null if it is not one. */
export function parsePairingCode(data: string): ServerInfo | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { ip, port, token, name } = parsed as Record<string, unknown>;
  if (typeof ip !== 'string' || typeof port !== 'number' || typeof token !== 'string') return null;
  return { ip, port, token, name: typeof name === 'string' ? name : undefined };
}
