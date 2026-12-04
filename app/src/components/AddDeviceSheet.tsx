import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NearbyServer } from '../devices';
import { radius, spacing, useTheme } from '../theme';
import type { ServerInfo } from '../types';
import { isPrivateIpv4 } from '../webos/protocol';
import { Button } from './Buttons';
import { Icon } from './Icon';
import { Sheet, SheetOption } from './Sheet';

/** What the sheet shows: the list of ways to add, or one of the forms. */
export type AddStep =
  | { step: 'menu' }
  | { step: 'pc'; server?: NearbyServer }
  | { step: 'projector' };

interface Props {
  /** Null hides the sheet. */
  state: AddStep | null;
  onChange: (state: AddStep | null) => void;
  onScan: () => void;
  onConnectServer: (info: ServerInfo) => void;
  onOpenProjector: (ip: string) => void;
  busy: boolean;
  error?: string;
}

const DEFAULT_PORT = '17890';

export function AddDeviceSheet({
  state,
  onChange,
  onScan,
  onConnectServer,
  onOpenProjector,
  busy,
  error,
}: Props) {
  const theme = useTheme();
  const [ip, setIp] = useState('');
  const [port, setPort] = useState(DEFAULT_PORT);
  const [token, setToken] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Each form starts empty; a nearby computer brings its own address.
  const step = state?.step;
  const nearby = state?.step === 'pc' ? state.server : undefined;
  useEffect(() => {
    setIp(nearby?.ip ?? '');
    setPort(String(nearby?.port ?? DEFAULT_PORT));
    setToken('');
    setFormError(null);
  }, [step, nearby]);

  const close = () => onChange(null);
  // Back from a form opened from the menu returns to the menu.
  const back = () => onChange(step === 'menu' || nearby ? null : { step: 'menu' });

  const input = [
    styles.input,
    { backgroundColor: theme.softSurface, color: theme.text, borderColor: theme.border },
  ];

  const submitServer = () => {
    const portNumber = Number(port);
    if (!ip.trim() || !Number.isInteger(portNumber) || portNumber <= 0 || !token.trim()) {
      setFormError(nearby ? 'Enter the pairing token' : 'Fill in the address, port and token');
      return;
    }
    setFormError(null);
    onConnectServer({ ip: ip.trim(), port: portNumber, token: token.trim(), name: nearby?.name });
  };

  const submitProjector = () => {
    const address = ip.trim();
    if (!isPrivateIpv4(address)) {
      setFormError('Enter the projector’s local IP address, like 192.168.1.50');
      return;
    }
    onOpenProjector(address);
  };

  const shownError = formError ?? error;

  let title = 'Add a device';
  if (step === 'pc') title = nearby ? `Pair ${nearby.name}` : 'Computer address';
  if (step === 'projector') title = 'LG projector';

  return (
    <Sheet visible={state !== null} title={title} onClose={close} onBack={back}>
      {step === 'menu' && (
        <View>
          <SheetOption
            icon={<Icon name="qr-code-outline" size={24} color={theme.primary} />}
            label="Scan a computer's QR code"
            hint="Shown by the server when it starts"
            onPress={() => {
              close();
              onScan();
            }}
          />
          <SheetOption
            icon={<Icon name="create-outline" size={24} color={theme.primary} />}
            label="Enter a computer's address"
            hint="IP, port and pairing token"
            onPress={() => onChange({ step: 'pc' })}
          />
          <SheetOption
            icon={<Icon name="tv-outline" size={24} color={theme.primary} />}
            label="LG projector by IP address"
            hint="For projectors that are not listed as nearby"
            onPress={() => onChange({ step: 'projector' })}
          />
        </View>
      )}

      {step === 'pc' && (
        <View style={styles.form}>
          {nearby ? (
            <Text style={[styles.hint, { color: theme.muted }]}>
              {nearby.ip}:{nearby.port} · Enter the token printed by the server.
            </Text>
          ) : (
            <View style={styles.row}>
              <TextInput
                style={[input, styles.grow]}
                placeholder="IP address"
                placeholderTextColor={theme.disabledText}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="decimal-pad"
                value={ip}
                onChangeText={setIp}
                autoFocus
              />
              <TextInput
                style={[input, styles.port]}
                placeholder="Port"
                placeholderTextColor={theme.disabledText}
                keyboardType="number-pad"
                value={port}
                onChangeText={setPort}
              />
            </View>
          )}
          <TextInput
            style={input}
            placeholder="Pairing token"
            placeholderTextColor={theme.disabledText}
            autoCapitalize="none"
            autoCorrect={false}
            value={token}
            onChangeText={setToken}
            onSubmitEditing={submitServer}
            autoFocus={nearby !== undefined}
          />
          {shownError && <FormError message={shownError} />}
          {busy ? (
            <ActivityIndicator color={theme.primary} style={styles.busy} />
          ) : (
            <Button label="Connect" onPress={submitServer} />
          )}
        </View>
      )}

      {step === 'projector' && (
        <View style={styles.form}>
          <TextInput
            style={input}
            placeholder="Projector IP address"
            placeholderTextColor={theme.disabledText}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="decimal-pad"
            value={ip}
            onChangeText={setIp}
            onSubmitEditing={submitProjector}
            autoFocus
          />
          <Text style={[styles.hint, { color: theme.muted }]}>
            Turn the projector on first. Its IP is in its network settings.
          </Text>
          {formError && <FormError message={formError} />}
          <Button label="Connect" onPress={submitProjector} />
        </View>
      )}
    </Sheet>
  );
}

function FormError({ message }: { message: string }) {
  const theme = useTheme();
  return (
    <View style={styles.errorRow}>
      <Icon name="alert-circle-outline" size={16} color={theme.danger} />
      <Text style={[styles.errorText, { color: theme.danger }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm },
  grow: { flex: 1 },
  port: { width: 96 },
  input: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: 16,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  hint: { fontSize: 14 },
  busy: { paddingVertical: spacing.md },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  errorText: { flex: 1, fontSize: 14, fontWeight: '600' },
});
