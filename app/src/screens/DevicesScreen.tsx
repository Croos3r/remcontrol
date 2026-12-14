import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddDeviceSheet, type AddStep } from '../components/AddDeviceSheet';
import { Button } from '../components/Buttons';
import { Card } from '../components/Card';
import { DeviceCard } from '../components/DeviceCard';
import { Icon } from '../components/Icon';
import { Sheet, SheetOption } from '../components/Sheet';
import { UndoBar } from '../components/UndoBar';
import type { Connection } from '../connection';
import {
  type NearbyDevice,
  nearbyDevices,
  projectorReach,
  type Reach,
  type SavedDevice,
  savedDevices,
  serverKey,
} from '../devices';
import { useNearbyProjectors, useNearbyServers } from '../discovery';
import { probeServer } from '../probe';
import { forgetConnection, loadRecentConnections, restoreConnection } from '../storage';
import { fonts, radius, spacing, useIsLandscape, useTheme } from '../theme';
import type { ServerInfo } from '../types';
import { useServerConnect } from '../useServerConnect';
import { type FoundProjector, lanAvailable } from '../webos/lan';
import {
  forgetProjector,
  loadCredentials,
  loadProjectors,
  type SavedProjector,
  saveProjector,
} from '../webos/storage';

const LOGO = require('../../assets/brand/logo.png');

/** How often saved computers are probed while this screen is open. */
const PROBE_EVERY_MS = 10000;
const PROBE_TIMEOUT_MS = 1500;
const ADD_KEY = 'add';

interface Props {
  onConnected: (conn: Connection, info: ServerInfo) => void;
  onOpenProjector: (projector: FoundProjector, options?: { wake?: boolean }) => void;
  onOpenScan: () => void;
  onOpenSettings: () => void;
}

interface Undo {
  message: string;
  restore: () => Promise<void>;
}

export default function DevicesScreen({
  onConnected,
  onOpenProjector,
  onOpenScan,
  onOpenSettings,
}: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const landscape = useIsLandscape();
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [projectors, setProjectors] = useState<SavedProjector[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [reach, setReach] = useState<Record<string, Reach>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [add, setAdd] = useState<AddStep | null>(null);
  const [menuFor, setMenuFor] = useState<SavedDevice | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);

  const foundServers = useNearbyServers();
  const nearbyProjectors = useNearbyProjectors();
  const { connect, pending, errors, clearError } = useServerConnect(onConnected);

  useEffect(() => {
    void Promise.all([loadRecentConnections(), loadProjectors()]).then(([s, p]) => {
      setServers(s);
      setProjectors(p);
      setLoaded(true);
    });
  }, []);

  const probe = useCallback(async (list: ServerInfo[], timeoutMs?: number) => {
    await Promise.all(
      list.map(async (server) => {
        const key = serverKey(server.ip, server.port);
        setReach((prev) => (prev[key] ? prev : { ...prev, [key]: 'checking' }));
        const ok = await probeServer(server, timeoutMs ? { timeoutMs } : {});
        setReach((prev) => ({ ...prev, [key]: ok ? 'online' : 'offline' }));
      }),
    );
  }, []);

  // Keep the computers' status fresh while the list is on screen.
  useEffect(() => {
    if (servers.length === 0) return;
    void probe(servers);
    const id = setInterval(() => void probe(servers, PROBE_TIMEOUT_MS), PROBE_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void probe(servers);
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [servers, probe]);

  const refresh = () => {
    setRefreshing(true);
    void Promise.all([probe(servers), nearbyProjectors.search()]).finally(() =>
      setRefreshing(false),
    );
  };

  const saved = useMemo(() => savedDevices(servers, projectors), [servers, projectors]);
  const nearby = useMemo(
    () => nearbyDevices(foundServers, nearbyProjectors.projectors, servers, projectors),
    [foundServers, nearbyProjectors.projectors, servers, projectors],
  );

  const canWake = (projector: SavedProjector) => lanAvailable && (projector.macs?.length ?? 0) > 0;

  const open = (device: SavedDevice) => {
    if (device.kind === 'pc') connect(device.server, device.key);
    else onOpenProjector(device.projector);
  };

  const forget = async (device: SavedDevice) => {
    setMenuFor(null);
    clearError(device.key);
    if (device.kind === 'pc') {
      const index = servers.findIndex(
        (s) => s.ip === device.server.ip && s.port === device.server.port,
      );
      setServers(await forgetConnection(device.server));
      setUndo({
        message: `Forgot ${device.title}`,
        restore: async () => setServers(await restoreConnection(device.server, index)),
      });
    } else {
      const { ip, ...details } = device.projector;
      const credentials = await loadCredentials(ip);
      setProjectors(await forgetProjector(ip));
      setUndo({
        message: `Forgot ${device.title}`,
        restore: async () => {
          if (credentials) await saveProjector(ip, credentials, details);
          setProjectors(await loadProjectors());
        },
      });
    }
  };

  const dismissUndo = useCallback(() => setUndo(null), []);

  const renderSaved = (device: SavedDevice) => {
    if (device.kind === 'pc') {
      return (
        <DeviceCard
          key={device.key}
          kind="pc"
          title={device.title}
          subtitle={device.subtitle}
          reach={reach[serverKey(device.server.ip, device.server.port)] ?? 'checking'}
          busy={pending === device.key}
          error={errors[device.key]}
          onPress={() => open(device)}
          onMore={() => setMenuFor(device)}
        />
      );
    }
    const status = projectorReach(
      device.projector.ip,
      nearbyProjectors.projectors,
      nearbyProjectors.searching,
    );
    const wake = status === 'offline' && canWake(device.projector);
    return (
      <DeviceCard
        key={device.key}
        kind="projector"
        title={device.title}
        subtitle={device.subtitle}
        // Without discovery there is nothing to base a status on.
        reach={nearbyProjectors.available ? status : undefined}
        actionLabel={wake ? 'Turn on' : undefined}
        onAction={() => onOpenProjector(device.projector, { wake: true })}
        onPress={() => open(device)}
        onMore={() => setMenuFor(device)}
      />
    );
  };

  const renderNearby = (device: NearbyDevice) => (
    <DeviceCard
      key={device.key}
      kind={device.kind}
      title={device.title}
      subtitle={device.subtitle}
      actionLabel="Pair"
      onAction={() => openNearby(device)}
      onPress={() => openNearby(device)}
    />
  );

  const openNearby = (device: NearbyDevice) => {
    if (device.kind === 'pc') {
      clearError(ADD_KEY);
      setAdd({ step: 'pc', server: device.server });
    } else {
      onOpenProjector(device.projector);
    }
  };

  const savedSection = (
    <View style={styles.section}>
      {saved.length > 0 && <SectionTitle>My devices</SectionTitle>}
      {saved.map(renderSaved)}
      {loaded && saved.length === 0 && (
        <Card style={styles.empty}>
          <Icon name="phone-portrait-outline" size={36} color={theme.primary} />
          <Text style={[styles.emptyTitle, { color: theme.text }]}>No devices yet</Text>
          <Text style={[styles.emptyText, { color: theme.muted }]}>
            Start the server on your computer and scan the QR code it shows, or pick a device found
            nearby.
          </Text>
          <Button label="Scan QR code" onPress={onOpenScan} style={styles.emptyButton} />
        </Card>
      )}
    </View>
  );

  const nearbySection = (
    <View style={styles.section}>
      <View style={styles.sectionRow}>
        <SectionTitle>Nearby</SectionTitle>
        {nearbyProjectors.searching && <ActivityIndicator size="small" color={theme.primary} />}
      </View>
      {nearby.map(renderNearby)}
      {nearby.length === 0 && (
        <Text style={[styles.note, { color: theme.muted }]}>
          {nearbyProjectors.searching
            ? 'Looking for computers and projectors on this network…'
            : 'Nothing new on this network. Use “Add a device” to connect by address.'}
        </Text>
      )}
    </View>
  );

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={refresh}
      colors={[theme.primary]}
      tintColor={theme.primary}
    />
  );

  const bottom = (
    <View style={styles.bottom}>
      {undo && (
        <UndoBar
          message={undo.message}
          onDismiss={dismissUndo}
          onUndo={() => {
            const { restore } = undo;
            setUndo(null);
            void restore();
          }}
        />
      )}
      <Button
        label="Add a device"
        icon={<Icon name="add" size={22} color={theme.onPrimary} />}
        onPress={() => {
          clearError(ADD_KEY);
          setAdd({ step: 'menu' });
        }}
      />
    </View>
  );

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.appBg,
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.md,
          paddingLeft: insets.left + spacing.lg,
          paddingRight: insets.right + spacing.lg,
        },
      ]}
    >
      <View style={styles.header}>
        <Image source={LOGO} style={styles.logo} resizeMode="contain" />
        <Text style={[styles.brand, { color: theme.text }]}>RemControl</Text>
        <TouchableOpacity
          style={styles.headerButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={onOpenSettings}
        >
          <Icon name="settings-outline" size={24} color={theme.text} />
        </TouchableOpacity>
      </View>

      {landscape ? (
        <View style={styles.columns}>
          <ScrollView
            style={styles.fill}
            contentContainerStyle={styles.scroll}
            refreshControl={refreshControl}
          >
            {savedSection}
          </ScrollView>
          <View style={styles.fill}>
            <ScrollView style={styles.fill} contentContainerStyle={styles.scroll}>
              {nearbySection}
            </ScrollView>
            {bottom}
          </View>
        </View>
      ) : (
        <>
          <ScrollView
            style={styles.fill}
            contentContainerStyle={styles.scroll}
            refreshControl={refreshControl}
          >
            {savedSection}
            {nearbySection}
          </ScrollView>
          {bottom}
        </>
      )}

      <AddDeviceSheet
        state={add}
        onChange={setAdd}
        onScan={onOpenScan}
        onConnectServer={(info) => connect(info, ADD_KEY)}
        onOpenProjector={(ip) => {
          setAdd(null);
          onOpenProjector({ ip });
        }}
        busy={pending === ADD_KEY}
        error={errors[ADD_KEY]}
      />

      <Sheet visible={menuFor !== null} title={menuFor?.title} onClose={() => setMenuFor(null)}>
        {menuFor && (
          <View>
            <SheetOption
              icon={
                <Icon
                  name={menuFor.kind === 'pc' ? 'desktop-outline' : 'tv-outline'}
                  size={22}
                  color={theme.primary}
                />
              }
              label={menuFor.kind === 'pc' ? 'Open trackpad' : 'Open remote'}
              onPress={() => {
                const device = menuFor;
                setMenuFor(null);
                open(device);
              }}
            />
            {menuFor.kind === 'projector' && canWake(menuFor.projector) && (
              <SheetOption
                icon={<Icon name="power" size={22} color={theme.primary} />}
                label="Turn on"
                hint="Sends a Wake-on-LAN signal"
                onPress={() => {
                  const { projector } = menuFor;
                  setMenuFor(null);
                  onOpenProjector(projector, { wake: true });
                }}
              />
            )}
            <SheetOption
              icon={<Icon name="trash-outline" size={22} color={theme.danger} />}
              label="Forget"
              hint="You can undo this for a few seconds"
              danger
              onPress={() => void forget(menuFor)}
            />
          </View>
        )}
      </Sheet>
    </View>
  );
}

function SectionTitle({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <Text style={[styles.sectionTitle, { color: theme.muted }]} accessibilityRole="header">
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  logo: { width: 36, height: 36, borderRadius: radius.sm },
  brand: { flex: 1, fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  columns: { flex: 1, flexDirection: 'row', gap: spacing.lg },
  fill: { flex: 1 },
  scroll: { gap: spacing.xl, paddingBottom: spacing.lg },
  section: { gap: spacing.sm },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sectionTitle: {
    fontFamily: fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  note: { fontSize: 14 },
  empty: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl },
  emptyTitle: { fontSize: 18, fontWeight: '800' },
  emptyText: { fontSize: 14, textAlign: 'center' },
  emptyButton: { alignSelf: 'stretch', marginTop: spacing.sm },
  bottom: { gap: spacing.sm, paddingTop: spacing.sm },
});
