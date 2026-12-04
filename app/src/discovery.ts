import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { NearbyServer } from './devices';
import { discoverProjectors, type FoundProjector, lanAvailable } from './webos/lan';

type Zeroconf = {
  on(event: string, cb: (service: ZeroconfService) => void): void;
  scan(type: string, protocol: string, domain?: string): void;
  stop(): void;
  removeDeviceListeners(): void;
};

type ZeroconfService = {
  name?: string;
  port?: number;
  addresses?: string[];
};

function createZeroconf(): Zeroconf | null {
  try {
    const mod = require('react-native-zeroconf') as { default: new () => Zeroconf };
    return new mod.default();
  } catch {
    return null;
  }
}

/** remcontrol servers announced over mDNS, for as long as the caller is mounted. */
export function useNearbyServers(): NearbyServer[] {
  const [servers, setServers] = useState<NearbyServer[]>([]);
  useEffect(() => {
    const zeroconf = createZeroconf();
    if (!zeroconf) return;
    zeroconf.on('resolved', (service) => {
      const ip = service.addresses?.find((a) => a.includes('.'));
      const port = service.port;
      if (!ip || !port) return;
      const entry = { name: service.name ?? ip, ip, port };
      setServers((prev) =>
        prev.some((s) => s.ip === ip && s.port === port) ? prev : [...prev, entry],
      );
    });
    zeroconf.scan('remcontrol', 'tcp', 'local.');
    return () => {
      zeroconf.stop();
      zeroconf.removeDeviceListeners();
    };
  }, []);
  return servers;
}

/** LG webOS projectors that answer an SSDP search. Searches on mount, when the
 * app comes back to the foreground, and on `search()`. */
export function useNearbyProjectors() {
  const [projectors, setProjectors] = useState<FoundProjector[]>([]);
  const [searching, setSearching] = useState(lanAvailable);
  const running = useRef(false);
  const mounted = useRef(true);

  const search = useCallback(() => {
    if (!lanAvailable || running.current) return Promise.resolve();
    running.current = true;
    setSearching(true);
    return discoverProjectors()
      .then(
        (found) => {
          if (mounted.current) setProjectors(found);
        },
        () => {},
      )
      .finally(() => {
        running.current = false;
        if (mounted.current) setSearching(false);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    void search();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void search();
    });
    return () => {
      mounted.current = false;
      sub.remove();
    };
  }, [search]);

  return { projectors, searching, search, available: lanAvailable };
}
