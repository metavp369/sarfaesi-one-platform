/**
 * SARFAESI ONE design tokens.
 * Brand: navy #062B59 and orange #FF9700 (Master PRD v1.0, brand assets).
 * Scales are derived around the two brand anchors (500 = navy anchor sits at 800,
 * orange anchor at 500) so UI can use tints without inventing new colours.
 */

export const colors = {
  navy: {
    50: '#EEF3FA',
    100: '#D6E2F2',
    200: '#ADC4E4',
    300: '#7B9FD0',
    400: '#4A78B6',
    500: '#2A5A98',
    600: '#1A457D',
    700: '#0F3667',
    800: '#062B59',
    900: '#041F41',
    950: '#02132A',
  },
  orange: {
    50: '#FFF6E8',
    100: '#FFE9C7',
    200: '#FFD38F',
    300: '#FFBC57',
    400: '#FFA82B',
    500: '#FF9700',
    600: '#DB7F00',
    700: '#B36700',
    800: '#8A4F00',
    900: '#613800',
    950: '#3A2100',
  },
  neutral: {
    0: '#FFFFFF',
    50: '#F7F8FA',
    100: '#EEF0F3',
    200: '#DDE1E7',
    300: '#C3C9D2',
    400: '#9AA3B0',
    500: '#717B8A',
    600: '#555E6C',
    700: '#3E4552',
    800: '#272C35',
    900: '#15181E',
  },
  success: { 50: '#ECFDF3', 500: '#12B76A', 700: '#027A48' },
  warning: { 50: '#FFFAEB', 500: '#F79009', 700: '#B54708' },
  danger: { 50: '#FEF3F2', 500: '#F04438', 700: '#B42318' },
  info: { 50: '#EFF8FF', 500: '#2E90FA', 700: '#175CD3' },
} as const;

export const brand = {
  primary: colors.navy[800],
  accent: colors.orange[500],
  tagline: 'Transparency Before Transaction',
  positioning: "India's Distressed Asset Intelligence Network",
} as const;

/** Semantic roles. Components use these, not raw scale values. */
export const semantic = {
  background: colors.neutral[0],
  surface: colors.neutral[50],
  surfaceInverse: colors.navy[800],
  text: colors.neutral[900],
  textMuted: colors.neutral[600],
  textInverse: colors.neutral[0],
  border: colors.neutral[200],
  primary: colors.navy[800],
  primaryHover: colors.navy[700],
  primaryForeground: colors.neutral[0],
  accent: colors.orange[500],
  accentHover: colors.orange[600],
  accentForeground: colors.navy[950],
  focusRing: colors.orange[400],
  // Verification badges: provenance is a product feature, so it gets its own colours.
  verified: colors.success[700],
  pendingReview: colors.warning[700],
  unverified: colors.neutral[500],
} as const;

export const typography = {
  // Noto Sans covers Latin and Devanagari (Hindi, Marathi) with matched metrics.
  fontFamily: {
    sans: "'Noto Sans', 'Noto Sans Devanagari', system-ui, -apple-system, 'Segoe UI', sans-serif",
    mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  fontSize: {
    xs: '0.75rem',
    sm: '0.875rem',
    base: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
    '2xl': '1.5rem',
    '3xl': '1.875rem',
    '4xl': '2.25rem',
    '5xl': '3rem',
  },
  fontWeight: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  lineHeight: { tight: 1.25, normal: 1.5, relaxed: 1.7 },
} as const;

export const spacing = {
  0: '0',
  1: '0.25rem',
  2: '0.5rem',
  3: '0.75rem',
  4: '1rem',
  5: '1.25rem',
  6: '1.5rem',
  8: '2rem',
  10: '2.5rem',
  12: '3rem',
  16: '4rem',
  20: '5rem',
  24: '6rem',
} as const;

export const radius = {
  none: '0',
  sm: '0.25rem',
  md: '0.5rem',
  lg: '0.75rem',
  xl: '1rem',
  full: '9999px',
} as const;

export const shadow = {
  sm: '0 1px 2px rgba(6, 43, 89, 0.06)',
  md: '0 4px 12px rgba(6, 43, 89, 0.08)',
  lg: '0 12px 32px rgba(6, 43, 89, 0.12)',
} as const;

export const breakpoints = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 } as const;

export const tokens = { colors, brand, semantic, typography, spacing, radius, shadow, breakpoints };
export type Tokens = typeof tokens;
