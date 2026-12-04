import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';
import { radius, spacing, useTheme } from '../theme';
import { discoverProjectors, type FoundProjector, lanAvailable } from '../webos/lan';
import { isPrivateIpv4 } from '../webos/protocol';
import {
  forgetProjector,
  loadProjectors,
  projectorTitle,
  type SavedProjector,
} from '../webos/storage';
import { Button } from './Buttons';
import { Card } from './Card';
import { Icon } from './Icon';

interface Props {
  onOpen: (projector: FoundProjector) => void;
  onError: (message: string | null) => void;
}

export function ProjectorTab({ onOpen, onError }: Props) {
  const theme = useTheme();
  const [ip, setIp] = useState('');
  const [saved, setSaved] = useState<SavedProjector[]>([]);
  const [found, setFound] = useState<FoundProjector[]>([]);
  const [searching, setSearching] = useState(false);

  const search = useCallback(() => {
    if (!lanAvailable) return;
    setSearching(true);
    discoverProjectors()
      .then(setFound, () => setFound([]))
      .finally(() => setSearching(false));
  }, []);

  useEffect(() => {
    void loadProjectors().then(setSaved);
    search();
  }, [search]);

  const submit = () => {
    const address = ip.trim();
    if (!isPrivateIpv4(address)) {
      onError('Enter the projector’s local IP address, like 192.168.1.50');
      return;
    }
    onError(null);
    onOpen({ ip: address });
  };

  const nearby = found.filter((f) => !saved.some((s) => s.ip === f.ip));

  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      {saved.map((projector) => (
        <View key={projector.ip} style={styles.row}>
          <ProjectorCard
            projector={projector}
            style={styles.fill}
            onPress={() => onOpen(projector)}
          />
          <TouchableOpacity
            style={[styles.forget, { borderColor: theme.border }]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Forget ${projectorTitle(projector)}`}
            onPress={() => void forgetProjector(projector.ip).then(setSaved)}
          >
            <Icon name="close" size={16} color={theme.muted} />
          </TouchableOpacity>
        </View>
      ))}

      {lanAvailable && (
        <>
          <View style={styles.heading}>
            <Text style={[styles.headingText, { color: theme.muted }]}>Nearby</Text>
            {searching ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <TouchableOpacity
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Search again"
                onPress={search}
              >
                <Icon name="refresh" size={18} color={theme.primary} />
              </TouchableOpacity>
            )}
          </View>
          {nearby.map((projector) => (
            <ProjectorCard
              key={projector.ip}
              projector={projector}
              onPress={() => {
                onError(null);
                onOpen(projector);
              }}
            />
          ))}
          {!searching && nearby.length === 0 && (
            <Text style={[styles.hint, { color: theme.muted }]}>
              {found.length > 0 ? 'No other projector found.' : 'No projector found.'}
            </Text>
          )}
        </>
      )}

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
        For LG projectors running webOS. Turn it on first. If it is not listed, find its IP in its
        network settings.
      </Text>
    </ScrollView>
  );
}

function ProjectorCard({
  projector,
  onPress,
  style,
}: {
  projector: FoundProjector;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const subtitle =
    projector.name && projector.model ? `${projector.model} · ${projector.ip}` : projector.ip;
  return (
    <TouchableOpacity style={style} accessibilityRole="button" onPress={onPress}>
      <Card style={styles.card}>
        <Icon name="tv-outline" size={22} color={theme.primary} />
        <View style={styles.fill}>
          <Text style={[styles.name, { color: theme.text }]} numberOfLines={1}>
            {projectorTitle(projector)}
          </Text>
          <Text style={[styles.address, { color: theme.muted }]}>{subtitle}</Text>
        </View>
        <Icon name="chevron-forward" size={20} color={theme.muted} />
      </Card>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md, paddingBottom: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fill: { flex: 1 },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  name: { fontSize: 16, fontWeight: '700' },
  address: { fontSize: 13, marginTop: 2 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  headingText: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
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
