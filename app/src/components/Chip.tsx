import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { radius, spacing, usePressScale, useTheme } from '../theme';

interface Props {
  label: string;
  active: boolean;
  onPress: () => void;
}

export function Chip({ label, active, onPress }: Props) {
  const theme = useTheme();
  const { onPressIn, onPressOut, animatedStyle } = usePressScale();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Animated.View style={animatedStyle}>
        <View
          style={[
            styles.bg,
            active
              ? { backgroundColor: theme.primarySoft, borderColor: theme.primary }
              : { backgroundColor: 'transparent', borderColor: theme.border },
          ]}
        >
          <Text style={[styles.label, { color: active ? theme.text : theme.muted }]}>{label}</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bg: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
});
