import { useCallback, useRef, useState } from 'react';
import { Connection } from './connection';
import { saveConnection } from './storage';
import type { ServerInfo } from './types';

/**
 * Connects to a computer on behalf of one place in the UI (a device card, the
 * add sheet, the scanner), identified by `key`, so the spinner and any error
 * show where the user tapped. One attempt at a time.
 */
export function useServerConnect(onConnected: (conn: Connection, info: ServerInfo) => void) {
  const [pending, setPending] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pendingRef = useRef<string | null>(null);

  const clearError = useCallback((key: string) => {
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const { [key]: _removed, ...rest } = prev;
      return rest;
    });
  }, []);

  const connect = useCallback(
    (info: ServerInfo, key: string) => {
      if (pendingRef.current) return;
      pendingRef.current = key;
      setPending(key);
      clearError(key);
      const finish = () => {
        pendingRef.current = null;
        setPending(null);
      };
      const conn = new Connection(info, {
        onOpen: () => {
          finish();
          void saveConnection(info);
          onConnected(conn, info);
        },
        onError: (message) => {
          finish();
          setErrors((prev) => ({ ...prev, [key]: message }));
        },
      });
      conn.connect();
    },
    [clearError, onConnected],
  );

  return { connect, pending, errors, clearError };
}
