import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/Buttons';
import { Card } from '../components/Card';
import { Icon, type IconName } from '../components/Icon';
import { DEFAULT_SENSITIVITY } from '../sensitivity';
import { radius, spacing, useIsLandscape, useTheme } from '../theme';
import { type FailReason, WebOsClient } from '../webos/client';
import { captureVolumeKeys, type FoundProjector, lanAvailable, wakeProjector } from '../webos/lan';
import type { Choice, RemoteButton, Volume } from '../webos/protocol';
import { openTvSocket, secureSocketAvailable } from '../webos/socket';
import {
  loadCredentials,
  loadProjector,
  type ProjectorDetails,
  projectorTitle,
  type SavedProjector,
  saveProjector,
  updateProjector,
} from '../webos/storage';

interface Props {
  ip: string;
  /** What discovery said about it, saved once it pairs. */
  found?: FoundProjector;
  /** Send Wake-on-LAN right away, for a projector known to be off. */
  wakeOnOpen?: boolean;
  sensitivity?: number;
  onExit: () => void;
}

type Status = 'connecting' | 'prompt' | 'waking' | 'ready' | FailReason;

/** Failures that a projector waking up (or a flaky network) can explain. */
const TRANSIENT: Status[] = ['closed', 'unreachable', 'timeout'];

const STATUS_TEXT: Record<Exclude<Status, 'ready'>, string> = {
  connecting: 'Connecting…',
  prompt: 'Accept the pairing request shown by the projector.',
  waking:
    'Waking the projector… This works only if it allows turning on over the network (on LG: Mobile TV On, or Quick Start+).',
  'bad-address': 'That is not a local network address.',
  unreachable: 'Projector not found. Check that it is on and on the same Wi-Fi.',
  'cert-changed':
    'The projector’s security certificate changed, so nothing was sent. If you reset or updated it, forget it and pair again. Otherwise another device may be using its address.',
  rejected: 'The projector refused the pairing. Try again, or forget it and pair again.',
  timeout: 'The projector stopped answering.',
  'input-denied': 'The projector did not grant remote control access to this app.',
  closed: 'Connection lost.',
};

const RECONNECT_DELAYS_MS = [1000, 2000, 4000];
/** How long to keep trying after a Wake-on-LAN packet, and how often. */
const WAKE_WINDOW_MS = 60000;
const WAKE_RETRY_MS = 3000;
/** Holding a volume key repeats fast; one step per this interval is plenty. */
const VOLUME_KEY_MIN_MS = 120;
const FLUSH_MS = 16;
const SCROLL_SENSITIVITY = 0.2;

export default function ProjectorScreen({
  ip,
  found,
  wakeOnOpen = false,
  sensitivity = DEFAULT_SENSITIVITY,
  onExit,
}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const landscape = useIsLandscape();
  const clientRef = useRef<WebOsClient | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [unencrypted, setUnencrypted] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [picker, setPicker] = useState<{ title: string; items: Choice[]; pick: Pick } | null>(null);
  const [saved, setSaved] = useState<SavedProjector | null>(null);
  const [volume, setVolume] = useState<Volume | null>(null);
  const [screenOff, setScreenOff] = useState(false);
  const wakeUntil = useRef(0);
  const reconnectRef = useRef<() => void>(() => {});

  const start = () => {
    wakeUntil.current = 0;
    reconnectRef.current();
  };

  useEffect(() => {
    let cancelled = false;
    let retries = 0;
    let everReady = false;
    let detailsFetched = false;
    let failed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const waking = () => Date.now() < wakeUntil.current;
    const reconnect = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      failed = false;
      setStatus(waking() ? 'waking' : 'connecting');
      clientRef.current?.connect();
    };
    reconnectRef.current = reconnect;

    // Model and MACs are only readable once paired; ask once per visit.
    const fetchDetails = async (client: WebOsClient) => {
      const details: ProjectorDetails = {};
      const model = client.modelName ?? (await client.systemInfo().catch(() => null));
      if (model) details.model = model;
      const macs = await client.macs().catch(() => []);
      if (macs.length > 0) details.macs = macs;
      if (Object.keys(details).length === 0 || cancelled) return;
      await updateProjector(ip, details);
      const updated = await loadProjector(ip);
      if (!cancelled) setSaved(updated);
    };

    void loadProjector(ip).then((entry) => {
      if (cancelled) return;
      setSaved(entry);
      if (wakeOnOpen && entry?.macs?.length) wakeRef.current(entry.macs);
    });

    void loadCredentials(ip).then((credentials) => {
      if (cancelled) return;
      const client = new WebOsClient(
        ip,
        credentials,
        openTvSocket,
        {
          onPrompt: () => setStatus('prompt'),
          onPaired: (paired) => {
            setUnencrypted(paired.pin === null);
            void saveProjector(ip, paired, {
              name: found?.name,
              model: client.modelName ?? found?.model,
            }).then(async () => {
              const entry = await loadProjector(ip);
              if (!cancelled) setSaved(entry);
            });
          },
          onReady: () => {
            everReady = true;
            failed = false;
            retries = 0;
            wakeUntil.current = 0;
            setStatus('ready');
            client.subscribeVolume(setVolume);
            if (!detailsFetched) {
              detailsFetched = true;
              void fetchDetails(client);
            }
          },
          onFail: (reason) => {
            failed = true;
            setVolume(null);
            const transient = TRANSIENT.includes(reason);
            // A projector that was just sent a wake packet takes a while to boot.
            if (transient && waking()) {
              setStatus('waking');
              timer = setTimeout(reconnect, WAKE_RETRY_MS);
              return;
            }
            wakeUntil.current = 0;
            setStatus(reason);
            // Retry only drops of a working session; anything else needs the user.
            if (
              everReady &&
              (reason === 'closed' || reason === 'unreachable') &&
              retries < RECONNECT_DELAYS_MS.length
            ) {
              timer = setTimeout(reconnect, RECONNECT_DELAYS_MS[retries]);
              retries += 1;
            }
          },
        },
        secureSocketAvailable,
      );
      clientRef.current = client;
      client.connect();
    });

    // Android drops sockets in the background, so pick up again on return.
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !failed || !everReady) return;
      retries = 0;
      reconnect();
    });

    return () => {
      cancelled = true;
      sub.remove();
      if (timer) clearTimeout(timer);
      reconnectRef.current = () => {};
      clientRef.current?.close();
      clientRef.current = null;
    };
  }, [ip, found, wakeOnOpen]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(id);
  }, [notice]);

  const macs = saved?.macs ?? [];
  const canWake = lanAvailable && macs.length > 0;

  const wake = (targets: string[] = macs) => {
    wakeUntil.current = Date.now() + WAKE_WINDOW_MS;
    setStatus('waking');
    wakeProjector(targets).then(
      () => reconnectRef.current(),
      () => {
        wakeUntil.current = 0;
        setStatus('unreachable');
        setNotice('Could not send the wake-up signal');
      },
    );
  };

  const wakeRef = useRef(wake);
  wakeRef.current = wake;

  const toggleScreen = () => {
    const client = clientRef.current;
    if (!client) return;
    const turningOff = !screenOff;
    (turningOff ? client.screenOff() : client.screenOn()).then(
      () => setScreenOff(turningOff),
      () => setNotice(turningOff ? 'Screen off failed' : 'Screen on failed'),
    );
  };

  // While the remote is usable, the phone's volume keys drive the projector.
  const lastVolumeKey = useRef(0);
  useEffect(() => {
    if (status !== 'ready') return;
    return captureVolumeKeys((direction) => {
      const now = Date.now();
      if (now - lastVolumeKey.current < VOLUME_KEY_MIN_MS) return;
      lastVolumeKey.current = now;
      const client = clientRef.current;
      if (!client) return;
      (direction === 'up' ? client.volumeUp() : client.volumeDown()).catch(() =>
        setNotice('Volume failed'),
      );
    });
  }, [status]);

  const run = (label: string, action: (client: WebOsClient) => Promise<unknown>) => {
    const client = clientRef.current;
    if (!client) return;
    action(client).catch(() => setNotice(`${label} failed`));
  };

  const press = (name: RemoteButton) => clientRef.current?.button(name);

  const choose = (title: string, load: (c: WebOsClient) => Promise<Choice[]>, pick: Pick) =>
    run(title, async (c) => setPicker({ title, items: await load(c), pick }));

  const sendText = () => {
    if (!text) return;
    run('Text', async (c) => {
      await c.text(text);
      setText('');
    });
  };

  const confirmPowerOff = () =>
    Alert.alert('Turn the projector off?', 'It may not be possible to turn it back on from here.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: () => run('Power', (c) => c.powerOff()) },
    ]);

  // Deltas accumulate here and are sent as whole units; the fractional rest
  // carries over so slow movements are not lost to rounding.
  const delta = useRef({ dx: 0, dy: 0, sx: 0, sy: 0 });
  useEffect(() => {
    if (status !== 'ready') return;
    const id = setInterval(() => {
      const d = delta.current;
      const dx = Math.trunc(d.dx);
      const dy = Math.trunc(d.dy);
      const sx = Math.trunc(d.sx);
      const sy = Math.trunc(d.sy);
      if (dx || dy) clientRef.current?.move(dx, dy);
      if (sx || sy) clientRef.current?.scroll(sx, sy);
      delta.current = { dx: d.dx - dx, dy: d.dy - dy, sx: d.sx - sx, sy: d.sy - sy };
    }, FLUSH_MS);
    return () => {
      clearInterval(id);
      delta.current = { dx: 0, dy: 0, sx: 0, sy: 0 };
    };
  }, [status]);

  const padGesture = useMemo(() => {
    const move = Gesture.Pan()
      .maxPointers(1)
      .runOnJS(true)
      .onChange((e) => {
        delta.current.dx += e.changeX * sensitivity;
        delta.current.dy += e.changeY * sensitivity;
      });
    const scroll = Gesture.Pan()
      .minPointers(2)
      .maxPointers(2)
      .runOnJS(true)
      .onChange((e) => {
        delta.current.sx += e.changeX * SCROLL_SENSITIVITY;
        delta.current.sy += e.changeY * SCROLL_SENSITIVITY;
      });
    const tap = Gesture.Tap()
      .maxDuration(200)
      .maxDistance(10)
      .runOnJS(true)
      .onEnd((_e, success) => {
        if (success) clientRef.current?.click();
      });
    return Gesture.Race(scroll, move, tap);
  }, [sensitivity]);

  const header = (
    <View style={styles.header}>
      <Key icon="chevron-back" label="Leave projector remote" onPress={onExit} />
      <View style={styles.fill}>
        <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
          {projectorTitle(saved ?? found ?? {})}
        </Text>
        <Text style={[styles.sub, { color: unencrypted ? theme.warn : theme.muted }]}>
          {unencrypted ? `${ip} · not encrypted` : ip}
        </Text>
      </View>
      {status === 'ready' && (
        <>
          <Key
            icon={screenOff ? 'eye-outline' : 'eye-off-outline'}
            label={screenOff ? 'Turn the picture back on' : 'Turn the picture off'}
            onPress={toggleScreen}
          />
          <Key icon="power" label="Power off" onPress={confirmPowerOff} color={theme.danger} />
        </>
      )}
    </View>
  );

  const frame = {
    backgroundColor: theme.appBg,
    paddingTop: insets.top + spacing.sm,
    paddingBottom: insets.bottom + spacing.sm,
    paddingLeft: insets.left + spacing.lg,
    paddingRight: insets.right + spacing.lg,
  };

  if (status !== 'ready') {
    const waiting = status === 'connecting' || status === 'prompt' || status === 'waking';
    const offerWake = !waiting && canWake && TRANSIENT.includes(status);
    return (
      <View style={[styles.container, frame]}>
        {header}
        <View style={styles.center}>
          {waiting ? (
            <ActivityIndicator color={theme.primary} />
          ) : (
            <Icon name="alert-circle-outline" size={40} color={theme.danger} />
          )}
          <Text style={[styles.status, { color: theme.text }]}>{STATUS_TEXT[status]}</Text>
          {notice && <Text style={[styles.sub, { color: theme.muted }]}>{notice}</Text>}
          {offerWake && <Button label="Turn on projector" onPress={() => wake()} />}
          {!waiting && (
            <Button
              label="Try again"
              variant={offerWake ? 'secondary' : 'primary'}
              onPress={start}
            />
          )}
        </View>
      </View>
    );
  }

  const inputColors = {
    backgroundColor: theme.surface,
    color: theme.text,
    borderColor: theme.border,
  };

  const navigation = (
    <>
      <View style={styles.row}>
        <Key icon="arrow-undo" label="Back" onPress={() => press('BACK')} />
        <Key icon="home" label="Home" onPress={() => press('HOME')} />
        <Key icon="settings" label="Projector settings" onPress={() => press('MENU')} />
      </View>
      <View style={styles.dpad}>
        <Key icon="chevron-up" label="Up" repeat onPress={() => press('UP')} />
        <View style={styles.row}>
          <Key icon="chevron-back" label="Left" repeat onPress={() => press('LEFT')} />
          <Key icon="ellipse-outline" label="OK" onPress={() => press('ENTER')} />
          <Key icon="chevron-forward" label="Right" repeat onPress={() => press('RIGHT')} />
        </View>
        <Key icon="chevron-down" label="Down" repeat onPress={() => press('DOWN')} />
      </View>
    </>
  );

  const extras = (
    <>
      <View style={[styles.row, styles.wrap]}>
        <Key
          icon="volume-low"
          label="Volume down"
          repeat
          onPress={() => run('Volume', (c) => c.volumeDown())}
        />
        <Key
          icon={volume?.muted ? 'volume-mute' : 'volume-medium'}
          label={volume ? `Mute (volume ${volume.level}${volume.muted ? ', muted' : ''})` : 'Mute'}
          badge={volume ? String(volume.level) : undefined}
          color={volume?.muted ? theme.warn : undefined}
          onPress={() => press('MUTE')}
        />
        <Key
          icon="volume-high"
          label="Volume up"
          repeat
          onPress={() => run('Volume', (c) => c.volumeUp())}
        />
        <Key icon="play" label="Play" onPress={() => press('PLAY')} />
        <Key icon="pause" label="Pause" onPress={() => press('PAUSE')} />
      </View>
      <View style={styles.row}>
        <Button
          label="Inputs"
          variant="secondary"
          onPress={() =>
            choose(
              'Inputs',
              (c) => c.inputs(),
              (c, id) => c.switchInput(id),
            )
          }
        />
        <Button
          label="Apps"
          variant="secondary"
          onPress={() =>
            choose(
              'Apps',
              (c) => c.apps(),
              (c, id) => c.launch(id),
            )
          }
        />
      </View>
      <View style={styles.row}>
        <TextInput
          style={[styles.input, inputColors]}
          placeholder="Type on the projector"
          placeholderTextColor={theme.disabledText}
          value={text}
          onChangeText={setText}
          onSubmitEditing={sendText}
          submitBehavior="submit"
        />
        <Key icon="send" label="Send text" onPress={sendText} />
        <Key
          icon="backspace-outline"
          label="Delete a character"
          repeat
          onPress={() => run('Delete', (c) => c.backspace())}
        />
        <Key
          icon="return-down-back"
          label="Enter"
          onPress={() => run('Enter', (c) => c.enterKey())}
        />
      </View>
    </>
  );

  const pad = (
    <GestureDetector gesture={padGesture}>
      <View style={[styles.pad, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.sub, { color: theme.muted }]}>
          {notice ?? 'Move · tap to click · 2 fingers to scroll'}
        </Text>
      </View>
    </GestureDetector>
  );

  return (
    <View style={[styles.container, frame]}>
      {header}
      {landscape ? (
        <View style={styles.columns}>
          <Controls>{navigation}</Controls>
          <Controls style={styles.extrasColumn}>{extras}</Controls>
          {pad}
        </View>
      ) : (
        <>
          <Controls>
            {navigation}
            {extras}
          </Controls>
          {pad}
        </>
      )}

      <Modal
        visible={picker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPicker(null)}
      >
        <Pressable style={styles.backdrop} onPress={() => setPicker(null)}>
          <Card style={styles.sheet}>
            <Text style={[styles.title, { color: theme.text }]}>{picker?.title}</Text>
            <ScrollView>
              {picker?.items.length === 0 && (
                <Text style={[styles.choice, { color: theme.muted }]}>Nothing available</Text>
              )}
              {picker?.items.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => {
                    const { title, pick } = picker;
                    setPicker(null);
                    run(title, (c) => pick(c, item.id));
                  }}
                >
                  <Text style={[styles.choice, { color: theme.text }]}>{item.title}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Card>
        </Pressable>
      </Modal>
    </View>
  );
}

/** A group of keys that takes only the space it needs and scrolls if cramped,
 * leaving the rest of the screen to the touchpad. */
function Controls({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView
      style={[styles.controls, style]}
      contentContainerStyle={styles.scroll}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

type Pick = (client: WebOsClient, id: string) => Promise<void>;

const KEY_SIZE = 52;
const REPEAT_DELAY_MS = 400;
const REPEAT_EVERY_MS = 150;

function Key({
  icon,
  label,
  onPress,
  color,
  badge,
  repeat = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  /** Small text in the corner, such as the volume level. */
  badge?: string;
  /** Holding the key keeps pressing it. */
  repeat?: boolean;
}) {
  const theme = useTheme();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  return (
    <TouchableOpacity
      style={[styles.key, { backgroundColor: theme.surface, borderColor: theme.border }]}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      delayLongPress={REPEAT_DELAY_MS}
      onLongPress={
        repeat
          ? () => {
              stop();
              onPress();
              timer.current = setInterval(onPress, REPEAT_EVERY_MS);
            }
          : undefined
      }
      onPressOut={stop}
    >
      <Icon name={icon} size={24} color={color ?? theme.primary} />
      {badge !== undefined && (
        <Text style={[styles.badge, { color: theme.muted }]} importantForAccessibility="no">
          {badge}
        </Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: spacing.md },
  columns: { flex: 1, flexDirection: 'row', gap: spacing.md },
  controls: { flexGrow: 0, flexShrink: 1 },
  extrasColumn: { width: 5 * KEY_SIZE + 4 * spacing.sm, flexShrink: 0 },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { fontSize: 17, fontWeight: '700' },
  sub: { fontSize: 13 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  status: { fontSize: 16, textAlign: 'center' },
  scroll: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  wrap: { flexWrap: 'wrap' },
  dpad: { alignItems: 'center', gap: spacing.sm },
  key: {
    width: KEY_SIZE,
    height: KEY_SIZE,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: KEY_SIZE,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  pad: {
    flex: 1,
    minWidth: 96,
    minHeight: 120,
    padding: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.lg,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: { maxHeight: '80%', gap: spacing.md, padding: spacing.lg },
  choice: { fontSize: 16, paddingVertical: spacing.md },
  badge: { position: 'absolute', right: 5, bottom: 2, fontSize: 11, fontWeight: '700' },
});
