import { type ReactNode, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card } from '../components/Card';
import { ScreenHeader } from '../components/ScreenHeader';
import { Slider } from '../components/Slider';
import type { Prefs } from '../prefs';
import { MAX_SENSITIVITY, MIN_SENSITIVITY, SENSITIVITY_STEP } from '../sensitivity';
import { fonts, spacing, useTheme } from '../theme';

interface Props {
  prefs: Prefs;
  onChange: (patch: Partial<Prefs>) => void;
  onBack: () => void;
}

export default function SettingsScreen({ prefs, onChange, onBack }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // The slider moves locally and is saved once released.
  const [speed, setSpeed] = useState(prefs.defaultSensitivity);

  const switchColors = {
    trackColor: { false: theme.disabled, true: theme.primary },
    thumbColor: Platform.OS === 'android' ? theme.surface : undefined,
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.appBg,
          paddingTop: insets.top + spacing.sm,
          paddingLeft: insets.left + spacing.lg,
          paddingRight: insets.right + spacing.lg,
        },
      ]}
    >
      <ScreenHeader title="Settings" onBack={onBack} />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xl }]}
      >
        <Section title="Trackpad">
          <Card style={styles.card}>
            <Row
              title="Pointer speed"
              hint="Starting speed when the trackpad opens."
              right={<Text style={[styles.value, { color: theme.text }]}>{speed.toFixed(1)}x</Text>}
            />
            <Slider
              accessibilityLabel="Pointer speed"
              value={speed}
              min={MIN_SENSITIVITY}
              max={MAX_SENSITIVITY}
              step={SENSITIVITY_STEP}
              onValueChange={setSpeed}
              onSlidingComplete={(v) => onChange({ defaultSensitivity: v })}
            />
          </Card>
          <Card style={styles.card}>
            <Row
              title="Floating keyboard button"
              hint="A button you can drag anywhere on the trackpad. Off puts it in the top bar."
              right={
                <Switch
                  accessibilityLabel="Floating keyboard button"
                  value={prefs.floatingKeyboard}
                  onValueChange={(v) => onChange({ floatingKeyboard: v })}
                  {...switchColors}
                />
              }
            />
          </Card>
        </Section>

        <Section title="Connection">
          <Card style={styles.card}>
            <Row
              title="Reconnect on launch"
              hint="Opens the trackpad of the last computer you used when the app starts."
              right={
                <Switch
                  accessibilityLabel="Reconnect on launch"
                  value={prefs.autoReconnect}
                  onValueChange={(v) => onChange({ autoReconnect: v })}
                  {...switchColors}
                />
              }
            />
          </Card>
        </Section>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.muted }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Row({ title, hint, right }: { title: string; hint: string; right: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <View style={styles.fill}>
        <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.hint, { color: theme.muted }]}>{hint}</Text>
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, gap: spacing.md },
  scroll: { gap: spacing.xl },
  section: { gap: spacing.sm },
  sectionTitle: {
    fontFamily: fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  card: { gap: spacing.sm, padding: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  fill: { flex: 1 },
  title: { fontSize: 16, fontWeight: '700' },
  hint: { fontSize: 13, marginTop: 2 },
  value: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
