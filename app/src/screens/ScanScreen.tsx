import { type BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/Buttons';
import { Icon } from '../components/Icon';
import { ScreenHeader } from '../components/ScreenHeader';
import type { Connection } from '../connection';
import { parsePairingCode } from '../pairing';
import { radius, spacing, useTheme } from '../theme';
import type { ServerInfo } from '../types';
import { useServerConnect } from '../useServerConnect';

const KEY = 'scan';
const RETRY_SAME_CODE_MS = 3000;

interface Props {
  onConnected: (conn: Connection, info: ServerInfo) => void;
  onBack: () => void;
}

export default function ScanScreen({ onConnected, onBack }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const { connect, pending, errors, clearError } = useServerConnect(onConnected);
  const [badCode, setBadCode] = useState(false);
  // The camera reports the same code many times a second; after a failure the
  // same code is tried again only once this much time has passed.
  const last = useRef({ code: '', at: 0 });

  const onBarcode = ({ data }: BarcodeScanningResult) => {
    const now = Date.now();
    if (pending || (data === last.current.code && now - last.current.at < RETRY_SAME_CODE_MS)) {
      return;
    }
    last.current = { code: data, at: now };
    const info = parsePairingCode(data);
    setBadCode(info === null);
    if (info) {
      clearError(KEY);
      connect(info, KEY);
    }
  };

  const error = errors[KEY];

  const size = Math.min(window.width, window.height) - 2 * spacing.xl - 120;
  const frame = Math.max(180, Math.min(size, 340));

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.appBg,
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.lg,
          paddingLeft: insets.left + spacing.lg,
          paddingRight: insets.right + spacing.lg,
        },
      ]}
    >
      <ScreenHeader title="Scan QR code" onBack={onBack} />
      <View style={styles.center}>
        {!permission?.granted ? (
          <>
            <Icon name="camera-outline" size={48} color={theme.muted} />
            <Text style={[styles.text, { color: theme.muted }]}>
              The camera is needed to read the QR code your computer shows.
            </Text>
            <Button label="Allow camera" onPress={() => void requestPermission()} />
          </>
        ) : (
          <>
            <View
              style={[styles.camera, { width: frame, height: frame, borderColor: theme.primary }]}
            >
              <CameraView
                style={StyleSheet.absoluteFill}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={onBarcode}
              />
              {pending && (
                <View style={styles.overlay}>
                  <ActivityIndicator color="#FFFFFF" size="large" />
                  <Text style={styles.overlayText}>Connecting…</Text>
                </View>
              )}
            </View>
            <Text style={[styles.text, { color: theme.muted }]}>
              Point the camera at the QR code in the server’s terminal.
            </Text>
            {(error || badCode) && (
              <View style={styles.errorRow}>
                <Icon name="alert-circle-outline" size={18} color={theme.danger} />
                <Text style={[styles.errorText, { color: theme.danger }]}>
                  {error ?? 'That QR code is not a remcontrol pairing code.'}
                </Text>
              </View>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: spacing.md },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  camera: { borderRadius: radius.lg, borderWidth: 3, overflow: 'hidden', backgroundColor: '#000' },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  overlayText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  text: { fontSize: 15, textAlign: 'center', maxWidth: 360 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: 360 },
  errorText: { flexShrink: 1, fontSize: 14, fontWeight: '600' },
});
