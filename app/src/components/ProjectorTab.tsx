import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { radius, spacing, useTheme } from '../theme';
import { isPrivateIpv4 } from '../webos/protocol';
import { forgetProjector, loadProjectors } from '../webos/storage';
import { Button } from './Buttons';
import { Card } from './Card';
import { Icon } from './Icon';

interface Props {
  onOpen: (ip: string) => void;
  onError: (message: string | null) => void;
}

export function ProjectorTab({ onOpen, onError }: Props) {
  const theme = useTheme();
  const [ip, setIp] = useState('');
  const [saved, setSaved] = useState<string[]>([]);

  useEffect(() => {
    void loadProjectors().then(setSaved);
  }, []);

  const submit = () => {
    const address = ip.trim();
    if (!isPrivateIpv4(address)) {
      onError('Enter the projector’s local IP address, like 192.168.1.50');
      return;
    }
    onError(null);
    onOpen(address);
  };

  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      {saved.map((address) => (
        <View key={address} style={styles.row}>
          <TouchableOpacity
            style={styles.fill}
            accessibilityRole="button"
            onPress={() => onOpen(address)}
          >
            <Card style={styles.card}>
              <Icon name="tv-outline" size={22} color={theme.primary} />
              <View style={styles.fill}>
                <Text style={[styles.name, { color: theme.text }]}>LG projector</Text>
                <Text style={[styles.address, { color: theme.muted }]}>{address}</Text>
              </View>
              <Icon name="chevron-forward" size={20} color={theme.muted} />
            </Card>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.forget, { borderColor: theme.border }]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Forget projector"
            onPress={() => void forgetProjector(address).then(setSaved)}
          >
            <Icon name="close" size={16} color={theme.muted} />
          </TouchableOpacity>
        </View>
      ))}
      <TextInput
        style={[
          styles.input,
          { backgroundColor: theme.surface, color: theme.text, borderColor: theme.border },
        ]}
        placeholder="LG projector IP address"
        placeholderTextColor={theme.disabledText}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="decimal-pad"
        value={ip}
        onChangeText={setIp}
        onSubmitEditing={submit}
      />
      <Button label="Connect projector" onPress={submit} />
      <Text style={[styles.hint, { color: theme.muted }]}>
        For LG projectors running webOS. Turn it on first, then find its IP in its network settings.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md, paddingBottom: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fill: { flex: 1 },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  name: { fontSize: 16, fontWeight: '700' },
  address: { fontSize: 13, marginTop: 2 },
  forget: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    fontSize: 16,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  hint: { fontSize: 14, textAlign: 'center' },
});
