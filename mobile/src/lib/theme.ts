// SNAKE Admin design tokens — charcoal / bone / grey / muted moss editorial identity.
import { Platform } from 'react-native';

export const colors = {
  charcoal: '#1f1f1d',
  ink: '#24241f',
  bone: '#f4f1ea',
  paper: '#fbfaf6',
  white: '#ffffff',
  grey: '#8a877f',
  muted: '#6f6c65',
  line: '#e2ded4',
  moss: '#6b7a5a',
  mossSoft: '#e8ecdf',
  danger: '#a33a2b',
  dangerSoft: '#f6e3df',
  warning: '#a3702b',
  warningSoft: '#f6ecd9',
  success: '#4f6b45',
  successSoft: '#e5eee0',
  overlay: 'rgba(31,31,29,0.45)',
} as const;

export const spacing = (n: number) => n * 4;

export const radius = {
  sm: 6,
  md: 10,
  lg: 16,
  pill: 999,
} as const;

export const font = {
  xs: 11,
  sm: 13,
  md: 15,
  lg: 18,
  xl: 22,
  xxl: 30,
} as const;

export const monoFont = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

export const theme = { colors, spacing, radius, font, monoFont } as const;
