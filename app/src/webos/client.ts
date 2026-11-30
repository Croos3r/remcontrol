import {
  type Choice,
  helloMessage,
  isPrivateIpv4,
  isTrustedPointerUrl,
  mainUrl,
  parseApps,
  parseInputs,
  parseMessage,
  pointer,
  type RemoteButton,
  registerMessage,
  requestMessage,
  type SsapMessage,
  SYSTEM_INFO_ID,
} from './protocol';

export interface TvSocket {
  /** `fingerprint` is the SHA-256 of the peer certificate, null on cleartext. */
  onopen: ((fingerprint: string | null) => void) | null;
  onmessage: ((data: string) => void) | null;
  /** Fires once, for both a failed connect and a later close. */
  onclose: ((reason: string) => void) | null;
  send(data: string): void;
  close(): void;
}

/** `pin` null on a wss URL means "first contact": accept and report the cert. */
export type TvSocketFactory = (url: string, pin: string | null) => TvSocket;

export const CERT_CHANGED = 'cert-changed';

export interface Credentials {
  clientKey: string;
  /** SHA-256 of the pinned certificate, or null when paired over cleartext. */
  pin: string | null;
}

export type FailReason =
  | 'bad-address'
  | 'unreachable'
  | 'cert-changed'
  | 'rejected'
  | 'timeout'
  | 'input-denied'
  | 'closed';

export interface WebOsEvents {
  onPrompt?: () => void;
  onPaired?: (credentials: Credentials) => void;
  onReady?: () => void;
  onFail?: (reason: FailReason) => void;
}

type Step = 'idle' | 'opening' | 'hello' | 'info' | 'register' | 'pointer' | 'ready';

interface Pending {
  resolve: (payload: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const OPEN_TIMEOUT_MS = 6000;
const STEP_TIMEOUT_MS = 10000;
/** The projector cancels its own prompt after 120s; wait slightly longer. */
const PROMPT_TIMEOUT_MS = 130000;

export class WebOsClient {
  private main: TvSocket | null = null;
  private input: TvSocket | null = null;
  private step: Step = 'idle';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = new Map<string, Pending>();
  private nextId = 1;
  private pin: string | null = null;
  private secure = false;

  constructor(
    readonly ip: string,
    private credentials: Credentials | null,
    private openSocket: TvSocketFactory,
    private events: WebOsEvents = {},
    private secureAvailable = true,
  ) {}

  /** True once the handshake is complete and input can be sent. */
  get ready(): boolean {
    return this.step === 'ready';
  }

  connect(): void {
    this.close();
    if (!isPrivateIpv4(this.ip)) {
      this.fail('bad-address');
      return;
    }
    // Once paired over TLS, never fall back: a network attacker could block
    // port 3001 to make us send the client key in the clear.
    if (this.credentials) this.open([this.credentials.pin !== null]);
    else this.open(this.secureAvailable ? [true, false] : [false]);
  }

  close(): void {
    this.step = 'idle';
    this.clearTimer();
    for (const socket of [this.main, this.input]) if (socket) discard(socket);
    this.main = null;
    this.input = null;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('closed'));
    }
    this.pending.clear();
  }

  button(name: RemoteButton): void {
    this.sendInput(pointer.button(name));
  }
  move(dx: number, dy: number): void {
    this.sendInput(pointer.move(dx, dy));
  }
  scroll(dx: number, dy: number): void {
    this.sendInput(pointer.scroll(dx, dy));
  }
  click(): void {
    this.sendInput(pointer.click());
  }

  async volumeUp(): Promise<void> {
    await this.request('audio/volumeUp');
  }
  async volumeDown(): Promise<void> {
    await this.request('audio/volumeDown');
  }
  async powerOff(): Promise<void> {
    await this.request('system/turnOff');
  }
  async text(value: string): Promise<void> {
    await this.request('com.webos.service.ime/insertText', { text: value, replace: 0 });
  }
  async backspace(): Promise<void> {
    await this.request('com.webos.service.ime/deleteCharacters', { count: 1 });
  }
  async enterKey(): Promise<void> {
    await this.request('com.webos.service.ime/sendEnterKey');
  }
  async apps(): Promise<Choice[]> {
    return parseApps(await this.request('com.webos.applicationManager/listLaunchPoints'));
  }
  async launch(id: string): Promise<void> {
    await this.request('system.launcher/launch', { id });
  }
  async inputs(): Promise<Choice[]> {
    return parseInputs(await this.request('tv/getExternalInputList'));
  }
  async switchInput(inputId: string): Promise<void> {
    await this.request('tv/switchInput', { inputId });
  }

  private open([secure, ...fallbacks]: boolean[]): void {
    this.step = 'opening';
    let socket: TvSocket;
    try {
      socket = this.openSocket(mainUrl(this.ip, secure), this.credentials?.pin ?? null);
    } catch {
      this.fail('unreachable');
      return;
    }
    this.main = socket;
    const failedToOpen = (reason: string) => {
      discard(socket);
      this.clearTimer();
      if (reason === CERT_CHANGED) this.fail('cert-changed');
      else if (fallbacks.length > 0) this.open(fallbacks);
      else this.fail('unreachable');
    };
    this.startTimer(OPEN_TIMEOUT_MS, () => failedToOpen('timeout'));
    socket.onopen = (fingerprint) => {
      if (secure && !fingerprint) {
        this.fail('unreachable');
        return;
      }
      this.secure = secure;
      this.pin = secure ? fingerprint : null;
      socket.onclose = () => this.fail('closed');
      this.advance('hello', helloMessage());
    };
    socket.onmessage = (data) => {
      const message = parseMessage(data);
      if (message) this.handle(message);
    };
    socket.onclose = failedToOpen;
  }

  private handle(message: SsapMessage): void {
    // Until registered only one message is ever outstanding, so match the reply
    // by type: webOS leaves the id out of its hello.
    if (this.step === 'hello') {
      if (message.type !== 'hello') return;
      // Newer webOS wants system info requested before registration. Its
      // answer (even an error) is irrelevant to us.
      this.advance('info', requestMessage(SYSTEM_INFO_ID, 'system/getSystemInfo'));
    } else if (this.step === 'info') {
      if (message.type !== 'response' && message.type !== 'error') return;
      this.advance('register', registerMessage(this.credentials?.clientKey ?? null));
    } else if (this.step === 'register') {
      this.handleRegistration(message);
    } else if (message.id) {
      this.settle(message.id, message);
    }
  }

  private handleRegistration(message: SsapMessage): void {
    if (message.type === 'error') {
      this.fail('rejected');
      return;
    }
    if (message.type === 'response') {
      if (message.payload.pairingType === 'PROMPT') {
        this.startTimer(PROMPT_TIMEOUT_MS, () => this.fail('timeout'));
        this.events.onPrompt?.();
      }
      return;
    }
    if (message.type !== 'registered') return;
    const key = message.payload['client-key'];
    const clientKey = typeof key === 'string' && key ? key : this.credentials?.clientKey;
    if (!clientKey) {
      this.fail('rejected');
      return;
    }
    this.clearTimer();
    this.credentials = { clientKey, pin: this.pin };
    this.step = 'pointer';
    this.events.onPaired?.(this.credentials);
    const main = this.main;
    this.request('com.webos.service.networkinput/getPointerInputSocket').then(
      (payload) => {
        if (this.main === main) this.openInput(payload.socketPath);
      },
      () => {
        if (this.main === main) this.fail('input-denied');
      },
    );
  }

  private openInput(url: unknown): void {
    if (!isTrustedPointerUrl(url, this.ip, this.secure)) {
      this.fail('input-denied');
      return;
    }
    let socket: TvSocket;
    try {
      socket = this.openSocket(url, this.pin);
    } catch {
      this.fail('input-denied');
      return;
    }
    this.input = socket;
    this.startTimer(STEP_TIMEOUT_MS, () => this.fail('timeout'));
    socket.onopen = () => {
      this.clearTimer();
      this.step = 'ready';
      this.events.onReady?.();
    };
    socket.onclose = (reason) => this.fail(reason === CERT_CHANGED ? 'cert-changed' : 'closed');
  }

  private request(uri: string, payload: object = {}): Promise<Record<string, unknown>> {
    const main = this.main;
    if (!main || (this.step !== 'ready' && this.step !== 'pointer')) {
      return Promise.reject(new Error('not connected'));
    }
    const id = `req_${this.nextId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('timeout'));
      }, STEP_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      main.send(requestMessage(id, uri, payload));
    });
  }

  private settle(id: string, message: SsapMessage): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (message.type === 'error' || message.payload.returnValue === false) {
      p.reject(new Error(message.error ?? 'request refused'));
    } else {
      p.resolve(message.payload);
    }
  }

  private advance(step: Step, data: string): void {
    this.step = step;
    this.startTimer(STEP_TIMEOUT_MS, () => this.fail('timeout'));
    this.main?.send(data);
  }

  private sendInput(data: string): void {
    if (this.ready) this.input?.send(data);
  }

  private fail(reason: FailReason): void {
    this.close();
    this.events.onFail?.(reason);
  }

  private startTimer(ms: number, onTimeout: () => void): void {
    this.clearTimer();
    this.timer = setTimeout(onTimeout, ms);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

function discard(socket: TvSocket): void {
  socket.onopen = null;
  socket.onmessage = null;
  socket.onclose = null;
  socket.close();
}
