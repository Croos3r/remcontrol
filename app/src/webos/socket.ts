import { requireOptionalNativeModule } from 'expo';
import type { TvSocket, TvSocketFactory } from './client';

type Subscription = { remove(): void };

interface PinnedSocketModule {
  open(id: number, url: string, pin: string | null): void;
  send(id: number, data: string): boolean;
  close(id: number): void;
  addListener(event: 'onOpen', cb: (e: { id: number; fingerprint: string }) => void): Subscription;
  addListener(event: 'onMessage', cb: (e: { id: number; data: string }) => void): Subscription;
  addListener(event: 'onClosed', cb: (e: { id: number; reason: string }) => void): Subscription;
}

// Null on iOS and in builds made before the native module was added.
const native = requireOptionalNativeModule<PinnedSocketModule>('PinnedSocket');

export const secureSocketAvailable = native !== null;

let nextId = 1;

export const openTvSocket: TvSocketFactory = (url, pin) =>
  url.startsWith('wss://') ? openPinned(url, pin) : openPlain(url);

function openPinned(url: string, pin: string | null): TvSocket {
  if (!native) throw new Error('TLS is unavailable in this build');
  const id = nextId++;
  const subscriptions: Subscription[] = [];
  const unsubscribe = () => {
    for (const s of subscriptions) s.remove();
  };
  const socket: TvSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data) => {
      native.send(id, data);
    },
    close: () => {
      unsubscribe();
      native.close(id);
    },
  };
  subscriptions.push(
    native.addListener('onOpen', (e) => {
      if (e.id === id) socket.onopen?.(e.fingerprint);
    }),
    native.addListener('onMessage', (e) => {
      if (e.id === id) socket.onmessage?.(e.data);
    }),
    native.addListener('onClosed', (e) => {
      if (e.id !== id) return;
      unsubscribe();
      socket.onclose?.(e.reason);
    }),
  );
  try {
    native.open(id, url, pin);
  } catch (error) {
    unsubscribe();
    throw error;
  }
  return socket;
}

function openPlain(url: string): TvSocket {
  const ws = new WebSocket(url);
  const socket: TvSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data) => {
      if (ws.readyState === 1) ws.send(data);
    },
    close: () => ws.close(),
  };
  ws.onopen = () => socket.onopen?.(null);
  ws.onmessage = (e) => {
    if (typeof e.data === 'string') socket.onmessage?.(e.data);
  };
  // React Native fires onclose after onerror, so onclose alone is enough.
  ws.onclose = () => socket.onclose?.('closed');
  return socket;
}
