/** Wire format for LG webOS's SSAP protocol: JSON requests on the main socket,
 * and newline-delimited text commands on a second "pointer input" socket. */

export const WSS_PORT = 3001;
export const WS_PORT = 3000;

export const HELLO_ID = 'hello';
export const SYSTEM_INFO_ID = 'sysinfo';
export const REGISTER_ID = 'register_0';

/** Only what the remote screen uses. Sent unsigned: newer firmware rejects the
 * LG test signature that other clients ship, and we are not LG's app. */
const PERMISSIONS = [
  'CONTROL_AUDIO',
  'CONTROL_TV_SCREEN',
  'CONTROL_INPUT_JOYSTICK',
  'CONTROL_INPUT_MEDIA_PLAYBACK',
  'CONTROL_INPUT_TEXT',
  'CONTROL_INPUT_TV',
  'CONTROL_MOUSE_AND_KEYBOARD',
  'CONTROL_POWER',
  'LAUNCH',
  'READ_INPUT_DEVICE_LIST',
  'READ_INSTALLED_APPS',
  'READ_NETWORK_STATE',
];

/** SSDP search target that webOS devices answer for remote-control clients. */
export const SSDP_SERVICE = 'urn:lge-com:service:webos-second-screen:1';

export type RemoteButton =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'ENTER'
  | 'BACK'
  | 'HOME'
  | 'MENU'
  | 'MUTE'
  | 'PLAY'
  | 'PAUSE';

export interface SsapMessage {
  type: string;
  id?: string;
  error?: string;
  payload: Record<string, unknown>;
}

export interface Choice {
  id: string;
  title: string;
}

export function mainUrl(ip: string, secure: boolean): string {
  return secure ? `wss://${ip}:${WSS_PORT}` : `ws://${ip}:${WS_PORT}`;
}

export function helloMessage(): string {
  return JSON.stringify({ id: HELLO_ID, type: 'hello', payload: {} });
}

export function requestMessage(id: string, uri: string, payload: object = {}): string {
  return JSON.stringify({ id, type: 'request', uri: `ssap://${uri}`, payload });
}

/** Unlike a request, the peer answers a subscription again on every change. */
export function subscribeMessage(id: string, uri: string): string {
  return JSON.stringify({ id, type: 'subscribe', uri: `ssap://${uri}`, payload: {} });
}

export function registerMessage(clientKey: string | null): string {
  return JSON.stringify({
    id: REGISTER_ID,
    type: 'register',
    payload: {
      forcePairing: false,
      pairingType: 'PROMPT',
      ...(clientKey ? { 'client-key': clientKey } : {}),
      manifest: { manifestVersion: 1, appVersion: '1.0', permissions: PERMISSIONS },
    },
  });
}

export function parseMessage(data: string): SsapMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.type !== 'string') return null;
  return {
    type: parsed.type,
    id: typeof parsed.id === 'string' ? parsed.id : undefined,
    error: typeof parsed.error === 'string' ? parsed.error : undefined,
    payload: isRecord(parsed.payload) ? parsed.payload : {},
  };
}

/** Deltas are sent as integers, matching the clients this format comes from. */
export const pointer = {
  button: (name: RemoteButton) => `type:button\nname:${name}\n\n`,
  move: (dx: number, dy: number) => `type:move\ndx:${dx}\ndy:${dy}\ndown:0\n\n`,
  scroll: (dx: number, dy: number) => `type:scroll\ndx:${dx}\ndy:${dy}\n\n`,
  click: () => 'type:click\n\n',
};

/** The pointer URL is supplied by the peer, so only accept one that points back
 * at the projector itself and does not downgrade from TLS to cleartext. */
export function isTrustedPointerUrl(url: unknown, ip: string, secure: boolean): url is string {
  if (typeof url !== 'string') return false;
  const match = /^(wss?):\/\/([0-9.]+):(\d+)\/[\x21-\x7e]*$/.exec(url);
  if (!match) return false;
  const [, scheme, host, port] = match;
  return (
    host === ip &&
    scheme === (secure ? 'wss' : 'ws') &&
    Number(port) === (secure ? WSS_PORT : WS_PORT)
  );
}

/** Literal private IPv4 only. First contact accepts any certificate in order to
 * pin it, which must never be possible against an internet host. */
export function isPrivateIpv4(ip: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!match) return false;
  const parts = match.slice(1);
  // Leading zeros are ambiguous (some resolvers read them as octal).
  if (parts.some((part) => part.length > 1 && part.startsWith('0'))) return false;
  const [a, b, c, d] = parts.map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

export function parseApps(payload: Record<string, unknown>): Choice[] {
  return parseChoices(payload.launchPoints, 'title').sort((x, y) => x.title.localeCompare(y.title));
}

export function parseInputs(payload: Record<string, unknown>): Choice[] {
  return parseChoices(payload.devices, 'label');
}

export interface Volume {
  level: number;
  muted: boolean;
}

/** webOS 4 puts the fields at the top level; later versions nest them in
 * `volumeStatus` and rename `muted` to `muteStatus`. */
export function parseVolume(payload: Record<string, unknown>): Volume | null {
  const source = isRecord(payload.volumeStatus) ? payload.volumeStatus : payload;
  const level = source.volume;
  if (typeof level !== 'number' || !Number.isFinite(level) || level < 0) return null;
  const muted = source.muteStatus ?? source.muted ?? source.mute;
  return { level: Math.round(level), muted: muted === true };
}

const MAX_NAME_LENGTH = 64;

/** Printable text only: these strings come from the network and end up on screen. */
export function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return name || null;
}

export function parseModelName(payload: Record<string, unknown>): string | null {
  return cleanName(payload.modelName);
}

/** MAC addresses of the projector's wired and Wi-Fi interfaces, for Wake-on-LAN. */
export function parseMacs(payload: Record<string, unknown>): string[] {
  const macs: string[] = [];
  for (const key of ['wiredInfo', 'wifiInfo']) {
    const info = payload[key];
    if (!isRecord(info)) continue;
    const mac = normalizeMac(info.macAddress);
    if (mac && !macs.includes(mac)) macs.push(mac);
  }
  return macs;
}

/** Lowercase colon form, or null for anything that is not a usable unicast MAC. */
export function normalizeMac(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match =
    /^([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})$/i.exec(
      value.trim(),
    );
  if (!match) return null;
  const bytes = match.slice(1).map((b) => b.toLowerCase());
  if (bytes.every((b) => b === '00') || bytes.every((b) => b === 'ff')) return null;
  // Multicast bit set: not a network card.
  if (Number.parseInt(bytes[0], 16) & 1) return null;
  return bytes.join(':');
}

function parseChoices(list: unknown, titleKey: string): Choice[] {
  if (!Array.isArray(list)) return [];
  const out: Choice[] = [];
  for (const item of list) {
    if (!isRecord(item) || typeof item.id !== 'string') continue;
    const title = item[titleKey];
    out.push({ id: item.id, title: typeof title === 'string' && title ? title : item.id });
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
