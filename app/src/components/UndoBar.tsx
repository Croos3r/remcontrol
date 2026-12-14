import { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { fonts, radius, spacing, useTheme } from '../theme';

const VISIBLE_MS = 5000;

/** "Forgot X · Undo" for a few seconds after a removal. */
export function UndoBar({
  message,
  onUndo,
  onDismiss,
}: {
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const theme = useTheme();
  useEffect(() => {
    const id = setTimeout(onDismiss, VISIBLE_MS);
    return () => clearTimeout(id);
  }, [onDismiss]);
  return (
    <View
      style={[styles.bar, { backgroundColor: theme.inverse, borderColor: theme.inverse }]}
      accessibilityLiveRegion="polite"
    >
      <Text style={[styles.message, { color: theme.onInverse }]} numberOfLines={2}>
        {message}
      </Text>
      <TouchableOpacity hitSlop={8} accessibilityRole="button" onPress={onUndo}>
        <Text style={[styles.undo, { color: theme.primary }]}>Undo</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  message: { flex: 1, fontSize: 15, fontWeight: '600' },
  undo: {
    fontFamily: fonts.mono,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
});
