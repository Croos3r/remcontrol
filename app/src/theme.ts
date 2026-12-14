import { Platform, useColorScheme, useWindowDimensions } from 'react-native';
import { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

export const radius = {
  sm: 4,
  md: 6,
  lg: 8,
  xl: 12,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
} as const;

export const fonts = {
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

export interface Theme {
  scheme: 'light' | 'dark';
  appBg: string;
  surface: string;
  softSurface: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  primarySoft: string;
  primaryText: string;
  onPrimary: string;
  inverse: string;
  onInverse: string;
  disabled: string;
  disabledText: string;
  danger: string;
  warn: string;
  ok: string;
  warnTint: string;
  dangerTint: string;
  statusLight: 'light' | 'dark';
}

const INK = '#1B1A21';
const CREAM = '#F3F2F3';
const GOLD = '#C7A763';

export const lightTheme: Theme = {
  scheme: 'light',
  appBg: CREAM,
  surface: '#EDECEE',
  softSurface: '#EBE5DA',
  border: '#D9D8DA',
  text: INK,
  muted: '#6F6E73',
  primary: GOLD,
  primarySoft: '#ECE3CF',
  primaryText: '#7D6229',
  onPrimary: INK,
  inverse: INK,
  onInverse: CREAM,
  disabled: '#D9D8DA',
  disabledText: '#9A999E',
  danger: '#CB3A3A',
  warn: '#CD8B00',
  ok: '#3F8F4D',
  warnTint: 'rgba(205,139,0,0.12)',
  dangerTint: 'rgba(203,58,58,0.1)',
  statusLight: 'dark',
};

export const darkTheme: Theme = {
  scheme: 'dark',
  appBg: INK,
  surface: '#24232A',
  softSurface: '#2C2828',
  border: '#35343A',
  text: CREAM,
  muted: '#8F8E93',
  primary: GOLD,
  primarySoft: '#322E2A',
  primaryText: GOLD,
  onPrimary: INK,
  inverse: CREAM,
  onInverse: INK,
  disabled: '#35343A',
  disabledText: '#6F6E73',
  danger: '#E06C6C',
  warn: '#CD8B00',
  ok: '#52A860',
  warnTint: 'rgba(205,139,0,0.15)',
  dangerTint: 'rgba(224,108,108,0.15)',
  statusLight: 'light',
};

export function useTheme(): Theme {
  const scheme = useColorScheme();
  return scheme === 'dark' ? darkTheme : lightTheme;
}

export function useIsLandscape() {
  const { width, height } = useWindowDimensions();
  return width >= height;
}

const SPRING = { damping: 18, stiffness: 300, mass: 0.8 };

export function usePressScale() {
  const scale = useSharedValue(1);
  const onPressIn = () => {
    scale.value = withSpring(0.97, SPRING);
  };
  const onPressOut = () => {
    scale.value = withSpring(1, SPRING);
  };
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  return { onPressIn, onPressOut, animatedStyle };
}
