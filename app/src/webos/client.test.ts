import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CERT_CHANGED, type Credentials, type TvSocket, WebOsClient } from './client';

const IP = '192.168.1.50';
const PIN = 'ab'.repeat(32);
const POINTER = `wss://${IP}:3001/resources/abc123/netinput.pointer.sock`;

type Fake = TvSocket & { url: string; pin: string | null; sent: string[]; closed: boolean };

function setup(credentials: Credentials | null = null, secureAvailable = true, ip = IP) {
  const sockets: Fake[] = [];
  const events = { onPrompt: vi.fn(), onPaired: vi.fn(), onReady: vi.fn(), onFail: vi.fn() };
  const client = new WebOsClient(
    ip,
    credentials,
    (url, pin) => {
      const s: Fake = {
        url,
        pin,
        sent: [],
        closed: false,
        onopen: null,
        onmessage: null,
        onclose: null,
        send: (d) => {
          s.sent.push(d);
        },
        close: () => {
          s.closed = true;
        },
      };
      sockets.push(s);
      return s;
    },
    events,
    secureAvailable,
  );
  return { client, sockets, events };
}

const last = (s: Fake) => JSON.parse(s.sent[s.sent.length - 1]);
const reply = (s: Fake, message: object) => s.onmessage?.(JSON.stringify(message));

function toRegister(s: Fake, fingerprint: string | null = PIN) {
  s.onopen?.(fingerprint);
  // As recorded from a PF50KS (webOS 4.1): the greeting carries no id.
  reply(s, {
    type: 'hello',
    payload: { protocolVersion: 1, deviceType: 'tv', deviceOS: 'webOS', deviceOSVersion: '4.1.0' },
  });
  reply(s, { type: 'error', id: 'sysinfo', error: '401', payload: {} });
}

async function toReady(ctx: ReturnType<typeof setup>, socketPath = POINTER) {
  ctx.client.connect();
  const main = ctx.sockets[0];
  toRegister(main);
  reply(main, { type: 'registered', id: 'register_0', payload: { 'client-key': 'k1' } });
  reply(main, { type: 'response', id: last(main).id, payload: { returnValue: true, socketPath } });
  await vi.advanceTimersByTimeAsync(0);
  ctx.sockets[1]?.onopen?.(PIN);
  return main;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('pairing', () => {
  it('sends hello, system info, then an unsigned register, in order', () => {
    const { client, sockets } = setup();
    client.connect();
    toRegister(sockets[0]);
    const sent = sockets[0].sent.map((d) => JSON.parse(d));
    expect(sent.map((m) => m.id)).toEqual(['hello', 'sysinfo', 'register_0']);
    expect(sent[1].uri).toBe('ssap://system/getSystemInfo');
    expect(sent[2].payload.pairingType).toBe('PROMPT');
    expect(sent[2].payload).not.toHaveProperty('client-key');
    expect(sent[2].payload.manifest).not.toHaveProperty('signed');
    expect(sent[2].payload.manifest).not.toHaveProperty('signatures');
  });

  it('announces the on-screen prompt and reports the key with the pin', async () => {
    const { client, sockets, events } = setup();
    client.connect();
    toRegister(sockets[0]);
    reply(sockets[0], {
      type: 'response',
      id: 'register_0',
      payload: { pairingType: 'PROMPT', returnValue: true },
    });
    expect(events.onPrompt).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(100000);
    expect(events.onFail).not.toHaveBeenCalled();
    reply(sockets[0], { type: 'registered', id: 'register_0', payload: { 'client-key': 'k1' } });
    expect(events.onPaired).toHaveBeenCalledWith({ clientKey: 'k1', pin: PIN });
  });

  it('pairs even if no handshake reply carries an id', () => {
    const { client, sockets, events } = setup();
    client.connect();
    const main = sockets[0];
    main.onopen?.(PIN);
    reply(main, { type: 'hello', payload: {} });
    reply(main, { type: 'response', payload: {} });
    reply(main, { type: 'response', payload: { pairingType: 'PROMPT' } });
    expect(events.onPrompt).toHaveBeenCalledOnce();
    reply(main, { type: 'registered', payload: { 'client-key': 'k1' } });
    expect(events.onPaired).toHaveBeenCalledWith({ clientKey: 'k1', pin: PIN });
  });

  it('waits for the hello instead of advancing on an unrelated message', () => {
    const { client, sockets } = setup();
    client.connect();
    sockets[0].onopen?.(PIN);
    reply(sockets[0], { type: 'response', payload: {} });
    expect(sockets[0].sent).toHaveLength(1);
  });

  it('fails when the user declines', () => {
    const { client, sockets, events } = setup();
    client.connect();
    toRegister(sockets[0]);
    reply(sockets[0], { type: 'error', id: 'register_0', error: '403 denied' });
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('rejected');
  });

  it('fails when the prompt is ignored', async () => {
    const { client, sockets, events } = setup();
    client.connect();
    toRegister(sockets[0]);
    reply(sockets[0], { type: 'response', id: 'register_0', payload: { pairingType: 'PROMPT' } });
    await vi.advanceTimersByTimeAsync(131000);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('timeout');
  });

  it('reuses a saved key and keeps it if the projector returns none', () => {
    const { client, sockets, events } = setup({ clientKey: 'saved', pin: PIN });
    client.connect();
    expect(sockets[0].pin).toBe(PIN);
    toRegister(sockets[0]);
    expect(last(sockets[0]).payload['client-key']).toBe('saved');
    reply(sockets[0], { type: 'registered', id: 'register_0', payload: {} });
    expect(events.onPaired).toHaveBeenCalledWith({ clientKey: 'saved', pin: PIN });
  });
});

describe('transport choice', () => {
  it('tries wss first and falls back to ws on first pairing', () => {
    const { client, sockets } = setup();
    client.connect();
    sockets[0].onclose?.('refused');
    expect(sockets.map((s) => s.url)).toEqual([`wss://${IP}:3001`, `ws://${IP}:3000`]);
  });

  it('falls back when port 3001 hangs, then reports unreachable', async () => {
    const { client, sockets, events } = setup();
    client.connect();
    await vi.advanceTimersByTimeAsync(6000);
    expect(sockets).toHaveLength(2);
    expect(sockets[0].closed).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('unreachable');
  });

  it('never downgrades a projector paired over TLS', () => {
    const { client, sockets, events } = setup({ clientKey: 'k', pin: PIN });
    client.connect();
    sockets[0].onclose?.('refused');
    expect(sockets).toHaveLength(1);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('unreachable');
  });

  it('does not fall back or send anything when the certificate changed', () => {
    const { client, sockets, events } = setup({ clientKey: 'k', pin: PIN });
    client.connect();
    sockets[0].onclose?.(CERT_CHANGED);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].sent).toEqual([]);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('cert-changed');
  });

  it('uses only ws when the native TLS module is missing', () => {
    const { client, sockets } = setup(null, false);
    client.connect();
    expect(sockets.map((s) => s.url)).toEqual([`ws://${IP}:3000`]);
  });

  it('refuses a wss socket that reports no certificate', () => {
    const { client, sockets, events } = setup();
    client.connect();
    sockets[0].onopen?.(null);
    expect(sockets[0].sent).toEqual([]);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('unreachable');
  });

  it('refuses a public address without opening a socket', () => {
    const { client, sockets, events } = setup(null, true, '8.8.8.8');
    client.connect();
    expect(sockets).toEqual([]);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('bad-address');
  });
});

describe('input socket', () => {
  it('opens the returned pointer URL with the same pin and becomes ready', async () => {
    const ctx = setup();
    await toReady(ctx);
    expect(ctx.sockets[1].url).toBe(POINTER);
    expect(ctx.sockets[1].pin).toBe(PIN);
    expect(ctx.events.onReady).toHaveBeenCalledOnce();
    expect(ctx.client.ready).toBe(true);
  });

  it.each([
    ['another host', 'wss://192.168.1.99:3001/x'],
    ['cleartext after a TLS pairing', `ws://${IP}:3000/x`],
    ['another port', `wss://${IP}:22/x`],
    ['userinfo tricks', `wss://${IP}:3001@evil.example/x`],
  ])('rejects a pointer URL with %s', async (_label, url) => {
    const ctx = setup();
    await toReady(ctx, url);
    expect(ctx.sockets).toHaveLength(1);
    expect(ctx.events.onFail).toHaveBeenCalledExactlyOnceWith('input-denied');
  });

  it('reports a denied input permission', async () => {
    const { client, sockets, events } = setup();
    client.connect();
    const main = sockets[0];
    toRegister(main);
    reply(main, { type: 'registered', id: 'register_0', payload: { 'client-key': 'k1' } });
    reply(main, { type: 'error', id: last(main).id, error: '401 insufficient permissions' });
    await vi.advanceTimersByTimeAsync(0);
    expect(events.onFail).toHaveBeenCalledExactlyOnceWith('input-denied');
  });

  it('writes the exact pointer wire bytes', async () => {
    const ctx = setup();
    await toReady(ctx);
    ctx.client.button('HOME');
    ctx.client.move(3, -4);
    ctx.client.scroll(0, 2);
    ctx.client.click();
    expect(ctx.sockets[1].sent).toEqual([
      'type:button\nname:HOME\n\n',
      'type:move\ndx:3\ndy:-4\ndown:0\n\n',
      'type:scroll\ndx:0\ndy:2\n\n',
      'type:click\n\n',
    ]);
  });

  it('sends no input before it is ready', () => {
    const { client, sockets } = setup();
    client.connect();
    client.button('UP');
    expect(sockets[0].sent).toEqual([]);
  });

  it('sends no input after it closes', async () => {
    const ctx = setup();
    await toReady(ctx);
    ctx.client.close();
    ctx.client.button('UP');
    expect(ctx.sockets[1].sent).toEqual([]);
  });
});

describe('requests', () => {
  it('matches replies by id and rejects refusals', async () => {
    const ctx = setup();
    const main = await toReady(ctx);
    const apps = ctx.client.apps();
    const appsId = last(main).id;
    const volume = ctx.client.volumeUp();
    const volumeId = last(main).id;
    reply(main, { type: 'response', id: volumeId, payload: { returnValue: false } });
    reply(main, {
      type: 'response',
      id: appsId,
      payload: { returnValue: true, launchPoints: [{ id: 'yt', title: 'YouTube' }, { bad: 1 }] },
    });
    await expect(volume).rejects.toThrow('request refused');
    await expect(apps).resolves.toEqual([{ id: 'yt', title: 'YouTube' }]);
  });

  it('times out an unanswered request', async () => {
    const ctx = setup();
    await toReady(ctx);
    const slow = expect(ctx.client.volumeUp()).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(10000);
    await slow;
  });

  it('rejects in-flight requests on close', async () => {
    const ctx = setup();
    await toReady(ctx);
    const inFlight = expect(ctx.client.volumeUp()).rejects.toThrow('closed');
    ctx.client.close();
    await inFlight;
  });

  it('reports a dropped connection once and reconnects with the learned pin', async () => {
    const ctx = setup();
    const main = await toReady(ctx);
    main.onclose?.('gone');
    expect(ctx.events.onFail).toHaveBeenCalledExactlyOnceWith('closed');
    expect(ctx.sockets[1].closed).toBe(true);
    ctx.client.connect();
    expect(ctx.sockets[2].pin).toBe(PIN);
  });

  it('ignores malformed frames', async () => {
    const ctx = setup();
    const main = await toReady(ctx);
    for (const bad of ['', 'null', '[]', '{', '{"type":1}']) main.onmessage?.(bad);
    expect(ctx.client.ready).toBe(true);
  });
});
