import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, spacing, useTheme } from '../theme';

interface Props {
  visible: boolean;
  title?: string;
  /** Backdrop tap, and the back button unless `onBack` is given. */
  onClose: () => void;
  /** The back button, for sheets with steps to go back through. */
  onBack?: () => void;
  children: ReactNode;
}

/** A panel that slides up from the bottom, within thumb reach. */
export function Sheet({ visible, title, onClose, onBack, children }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onBack ?? onClose}
    >
      {/* Android draws edge to edge, so the window does not shrink for the
          keyboard: lift the sheet ourselves. */}
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              borderColor: theme.border,
              paddingBottom: insets.bottom + spacing.lg,
              paddingLeft: insets.left + spacing.lg,
              paddingRight: insets.right + spacing.lg,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />
          {title && <Text style={[styles.title, { color: theme.text }]}>{title}</Text>}
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One tappable line in a sheet. */
export function SheetOption({
  icon,
  label,
  hint,
  danger = false,
  onPress,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  danger?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        { backgroundColor: pressed ? theme.softSurface : 'transparent' },
      ]}
    >
      <View style={styles.optionIcon}>{icon}</View>
      <View style={styles.fill}>
        <Text style={[styles.optionLabel, { color: danger ? theme.danger : theme.text }]}>
          {label}
        </Text>
        {hint && <Text style={[styles.optionHint, { color: theme.muted }]}>{hint}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingTop: spacing.sm,
    gap: spacing.md,
    maxHeight: '90%',
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  title: { fontSize: 18, fontWeight: '800' },
  fill: { flex: 1 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  optionIcon: { width: 32, alignItems: 'center' },
  optionLabel: { fontSize: 16, fontWeight: '700' },
  optionHint: { fontSize: 13, marginTop: 2 },
});
