import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Reach } from '../devices';
import { REACH_LABEL } from '../devices';
import { radius, spacing, useTheme } from '../theme';
import { Card } from './Card';
import { Icon, type IconName } from './Icon';

interface Props {
  kind: 'pc' | 'projector';
  title: string;
  subtitle: string;
  onPress: () => void;
  /** Long-press and the "more" button; omitted for unsaved devices. */
  onMore?: () => void;
  reach?: Reach;
  /** Text of a small action shown on the right instead of the chevron. */
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
  error?: string;
}

const KIND_ICON: Record<Props['kind'], IconName> = {
  pc: 'desktop-outline',
  projector: 'tv-outline',
};

export function DeviceCard({
  kind,
  title,
  subtitle,
  onPress,
  onMore,
  reach,
  actionLabel,
  onAction,
  busy = false,
  error,
}: Props) {
  const theme = useTheme();
  const reachColor =
    reach === 'online' ? theme.ok : reach === 'offline' ? theme.muted : theme.disabledText;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onMore}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={`${title}${reach ? `, ${REACH_LABEL[reach]}` : ''}`}
      accessibilityHint={kind === 'pc' ? 'Opens the trackpad' : 'Opens the projector remote'}
    >
      <Card style={[styles.card, error ? { borderColor: theme.danger } : null]}>
        <View style={styles.row}>
          <View style={[styles.icon, { backgroundColor: theme.softSurface }]}>
            <Icon name={KIND_ICON[kind]} size={22} color={theme.primary} />
          </View>
          <View style={styles.fill}>
            <Text style={[styles.title, { color: theme.text }]} numberOfLines={1}>
              {title}
            </Text>
            <Text style={[styles.subtitle, { color: theme.muted }]} numberOfLines={1}>
              {subtitle}
            </Text>
            {reach && !busy && (
              <View style={styles.reach}>
                <View style={[styles.dot, { backgroundColor: reachColor }]} />
                <Text style={[styles.reachText, { color: reachColor }]}>{REACH_LABEL[reach]}</Text>
              </View>
            )}
            {busy && (
              <View style={styles.reach}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={[styles.reachText, { color: theme.primaryText }]}>Connecting…</Text>
              </View>
            )}
          </View>
          {actionLabel && onAction ? (
            <Pressable
              onPress={onAction}
              disabled={busy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${actionLabel} ${title}`}
              style={[styles.action, { borderColor: theme.primary }]}
            >
              <Text style={[styles.actionText, { color: theme.primaryText }]}>{actionLabel}</Text>
            </Pressable>
          ) : (
            !onMore && <Icon name="chevron-forward" size={20} color={theme.muted} />
          )}
          {onMore && (
            <Pressable
              onPress={onMore}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`More options for ${title}`}
              style={styles.more}
            >
              <Icon name="ellipsis-vertical" size={20} color={theme.muted} />
            </Pressable>
          )}
        </View>
        {error && (
          <View style={styles.errorRow}>
            <Icon name="alert-circle-outline" size={16} color={theme.danger} />
            <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
          </View>
        )}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  icon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { flex: 1 },
  title: { fontSize: 16, fontWeight: '700' },
  subtitle: { fontSize: 13, marginTop: 1 },
  reach: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  reachText: { fontSize: 13, fontWeight: '600' },
  action: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  actionText: { fontSize: 14, fontWeight: '700' },
  more: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  errorText: { flex: 1, fontSize: 13, fontWeight: '600' },
});
