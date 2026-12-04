/** The home screen's device list: saved computers and projectors in one list,
 * plus what discovery finds that is not saved yet. Pure, so it is unit-tested
 * without rendering. */
import type { ServerInfo } from './types';
import type { FoundProjector } from './webos/lan';
import { projectorTitle, type SavedProjector } from './webos/storage';

/** A computer announced over mDNS. Has no token: pairing asks for it. */
export interface NearbyServer {
  name: string;
  ip: string;
  port: number;
}

export type Reach = 'checking' | 'online' | 'offline';

export type SavedDevice =
  | { kind: 'pc'; key: string; title: string; subtitle: string; server: ServerInfo }
  | { kind: 'projector'; key: string; title: string; subtitle: string; projector: SavedProjector };

export type NearbyDevice =
  | { kind: 'pc'; key: string; title: string; subtitle: string; server: NearbyServer }
  | { kind: 'projector'; key: string; title: string; subtitle: string; projector: FoundProjector };

export function serverKey(ip: string, port: number): string {
  return `${ip}:${port}`;
}

export function serverTitle(server: { ip: string; port: number; name?: string }): string {
  return server.name?.trim() || serverKey(server.ip, server.port);
}

function projectorSubtitle(projector: FoundProjector): string {
  // The title already shows the model when there is no name.
  return projector.name && projector.model ? `${projector.model} · ${projector.ip}` : projector.ip;
}

/** Computers first, then projectors, each most recently used first. */
export function savedDevices(servers: ServerInfo[], projectors: SavedProjector[]): SavedDevice[] {
  return [
    ...servers.map(
      (server): SavedDevice => ({
        kind: 'pc',
        key: `pc:${serverKey(server.ip, server.port)}`,
        title: serverTitle(server),
        subtitle: serverKey(server.ip, server.port),
        server,
      }),
    ),
    ...projectors.map(
      (projector): SavedDevice => ({
        kind: 'projector',
        key: `projector:${projector.ip}`,
        title: projectorTitle(projector),
        subtitle: projectorSubtitle(projector),
        projector,
      }),
    ),
  ];
}

/** Discovered devices that are not saved yet. */
export function nearbyDevices(
  foundServers: NearbyServer[],
  foundProjectors: FoundProjector[],
  servers: ServerInfo[],
  projectors: SavedProjector[],
): NearbyDevice[] {
  const out: NearbyDevice[] = [];
  for (const server of foundServers) {
    if (servers.some((s) => s.ip === server.ip && s.port === server.port)) continue;
    out.push({
      kind: 'pc',
      key: `pc:${serverKey(server.ip, server.port)}`,
      title: serverTitle(server),
      subtitle: serverKey(server.ip, server.port),
      server,
    });
  }
  for (const projector of foundProjectors) {
    if (projectors.some((p) => p.ip === projector.ip)) continue;
    out.push({
      kind: 'projector',
      key: `projector:${projector.ip}`,
      title: projectorTitle(projector),
      subtitle: projectorSubtitle(projector),
      projector,
    });
  }
  return out;
}

/** Projectors have no cheap probe; one that answers discovery is on. */
export function projectorReach(
  ip: string,
  foundProjectors: FoundProjector[],
  searching: boolean,
): Reach {
  if (foundProjectors.some((p) => p.ip === ip)) return 'online';
  return searching ? 'checking' : 'offline';
}

export const REACH_LABEL: Record<Reach, string> = {
  checking: 'Checking…',
  online: 'Online',
  offline: 'Offline',
};
