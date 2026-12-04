import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Card } from './src/components/Card';
import { Icon } from './src/components/Icon';
import { Connection } from './src/connection';
import { DEFAULT_PREFS, loadPrefs, type Prefs, savePrefs } from './src/prefs';
import DevicesScreen from './src/screens/DevicesScreen';
import ProjectorScreen from './src/screens/ProjectorScreen';
import ScanScreen from './src/screens/ScanScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import TrackpadScreen from './src/screens/TrackpadScreen';
import { loadLastConnection } from './src/storage';
import { useTheme } from './src/theme';
import type { ServerInfo } from './src/types';
import type { FoundProjector } from './src/webos/lan';

type Screen = 'restoring' | 'devices' | 'scan' | 'settings' | 'trackpad' | 'projector';

/** On the touchpad screens an edge swipe can fire Android's back gesture by
 * accident, so leaving takes a second press within this time. */
const CONFIRM_BACK_MS = 2000;

export default function App() {
  const theme = useTheme();
  const [screen, setScreen] = useState<Screen>('restoring');
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [projector, setProjector] = useState<{
    target: FoundProjector;
    wake: boolean;
  } | null>(null);
  const lastBack = useRef(0);
  const connectionRef = useRef<Connection | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadPrefs().then((loaded) => {
      if (cancelled) return;
      setPrefs(loaded);
      if (!loaded.autoReconnect) {
        setScreen('devices');
        return;
      }
      void loadLastConnection().then((info: ServerInfo | null) => {
        if (cancelled || !info) {
          setScreen('devices');
          return;
        }
        const timer = setTimeout(() => {
          if (cancelled) return;
          connectionRef.current?.close();
          connectionRef.current = null;
          setScreen('devices');
        }, 5000);
        const conn = new Connection(info, {
          onOpen: () => {
            clearTimeout(timer);
            if (cancelled) {
              conn.close();
              return;
            }
            connectionRef.current = conn;
            setScreen('trackpad');
          },
          onError: () => {
            clearTimeout(timer);
            if (cancelled) return;
            connectionRef.current?.close();
            connectionRef.current = null;
            setScreen('devices');
          },
        });
        connectionRef.current = conn;
        conn.connect();
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onConnected = (conn: Connection) => {
    connectionRef.current = conn;
    setScreen('trackpad');
  };

  const onOpenProjector = (target: FoundProjector, options?: { wake?: boolean }) => {
    setProjector({ target, wake: options?.wake ?? false });
    setScreen('projector');
  };

  const onDisconnect = useCallback(() => {
    connectionRef.current?.close();
    connectionRef.current = null;
    setScreen('devices');
  }, []);

  const updatePrefs = (patch: Partial<Prefs>) => {
    setPrefs((prev) => {
      const next = { ...(prev ?? DEFAULT_PREFS), ...patch };
      void savePrefs(next);
      return next;
    });
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'scan' || screen === 'settings') {
        setScreen('devices');
        return true;
      }
      if (screen === 'trackpad' || screen === 'projector') {
        const now = Date.now();
        if (now - lastBack.current > CONFIRM_BACK_MS) {
          lastBack.current = now;
          const what = screen === 'trackpad' ? 'disconnect' : 'leave the remote';
          if (Platform.OS === 'android') {
            ToastAndroid.show(`Press back again to ${what}`, ToastAndroid.SHORT);
          }
          return true;
        }
        lastBack.current = 0;
        if (screen === 'trackpad') onDisconnect();
        else setScreen('devices');
        return true;
      }
      // Home screen: let Android close the app.
      return false;
    });
    return () => sub.remove();
  }, [screen, onDisconnect]);

  const onFabPositionChange = (pos: { x: number; y: number }) => {
    setPrefs((prev) => {
      if (!prev) return prev;
      const next = { ...prev, fabPosition: pos };
      void savePrefs(next);
      return next;
    });
  };

  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: theme.appBg }]}>
      <SafeAreaProvider>
        <StatusBar style={theme.statusLight} />
        {screen === 'restoring' && (
          <View style={styles.center}>
            <Card style={styles.restoringCard}>
              <Icon name="wifi" size={32} color={theme.primary} />
              <View style={styles.restoringText}>
                <Text style={[styles.restoringTitle, { color: theme.text }]}>Reconnecting</Text>
                <Text style={[styles.restoringSub, { color: theme.muted }]}>
                  to the last server…
                </Text>
              </View>
              <ActivityIndicator color={theme.primary} />
            </Card>
          </View>
        )}
        {screen === 'devices' && (
          <DevicesScreen
            onConnected={onConnected}
            onOpenProjector={onOpenProjector}
            onOpenScan={() => setScreen('scan')}
            onOpenSettings={() => setScreen('settings')}
          />
        )}
        {screen === 'scan' && (
          <ScanScreen onConnected={onConnected} onBack={() => setScreen('devices')} />
        )}
        {screen === 'settings' && (
          <SettingsScreen
            prefs={prefs ?? DEFAULT_PREFS}
            onChange={updatePrefs}
            onBack={() => setScreen('devices')}
          />
        )}
        {screen === 'projector' && projector && (
          <ProjectorScreen
            ip={projector.target.ip}
            found={projector.target}
            wakeOnOpen={projector.wake}
            sensitivity={prefs?.defaultSensitivity}
            onExit={() => setScreen('devices')}
          />
        )}
        {screen === 'trackpad' && connectionRef.current && (
          <TrackpadScreen
            connection={connectionRef.current}
            onDisconnect={onDisconnect}
            initialSensitivity={prefs?.defaultSensitivity}
            initialFabPosition={prefs?.fabPosition ?? null}
            floatingKeyboard={prefs?.floatingKeyboard ?? true}
            onFabPositionChange={onFabPositionChange}
          />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  restoringCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 18,
    minWidth: 280,
  },
  restoringText: {
    flex: 1,
  },
  restoringTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  restoringSub: {
    fontSize: 14,
    marginTop: 2,
  },
});
