/**
 * Midnight theme — calm blue-black surfaces with a single teal accent.
 * Colour is used for meaning (accent = primary action / selection,
 * soft tints = categories, status colours = state), never as decoration.
 * Every screen reads from these tokens, so retuning here re-skins the app.
 */

export const palette = {
  mint50: '#E6FFFA',
  teal200: '#99F6E4',
  teal300: '#5EEAD4',
  teal400: '#2DD4BF',
  teal500: '#14B8A6',
  teal600: '#0D9488',
  teal700: '#0F766E',
  teal900: '#064E47',
  ink950: '#042F2B',
} as const;

export const colors = {
  // Blue-black neutrals
  bg: '#0B1015',
  bgElevated: '#10161D',
  surface: '#141B23',
  surfaceRaised: '#1C2530',
  surfaceRecessed: '#0E141A',
  surfaceSubtle: 'rgba(148, 163, 184, 0.06)',
  track: '#26313D',
  backdrop: 'rgba(3, 6, 9, 0.72)',
  handle: 'rgba(148, 163, 184, 0.30)',

  // Hairline borders
  border: 'rgba(148, 163, 184, 0.14)',
  borderSubtle: 'rgba(148, 163, 184, 0.08)',
  borderStrong: 'rgba(148, 163, 184, 0.22)',
  borderDashed: 'rgba(148, 163, 184, 0.26)',

  // Accent (primary actions, selection, focus)
  accent: palette.teal400,
  accentBright: palette.teal300,
  accentSoft: 'rgba(45, 212, 191, 0.14)',
  accentSofter: 'rgba(45, 212, 191, 0.08)',
  accentBorder: 'rgba(45, 212, 191, 0.34)',
  accentDeep: '#12302E',
  accentDeepBorder: 'rgba(45, 212, 191, 0.26)',
  onAccent: palette.ink950,
  highlight: palette.teal300,

  // Neutral light foreground (kept for neutral status dots)
  silver: '#A9B6C0',

  // Typography
  textPrimary: '#EEF3F6',
  textSecondary: '#A9B6C0',
  textMuted: '#8394A1',
  textDim: '#5B6B78',

  // Functional status
  statusLive: '#34D399',
  statusLiveSoft: 'rgba(52, 211, 153, 0.14)',
  statusLiveBorder: 'rgba(52, 211, 153, 0.32)',
  statusWarn: '#FCD34D',
  statusWarnSoft: 'rgba(251, 191, 36, 0.14)',
  statusWarnBorder: 'rgba(251, 191, 36, 0.32)',
  statusDanger: '#FCA5A5',
  statusDangerSoft: 'rgba(248, 113, 113, 0.13)',
  statusDangerBorder: 'rgba(248, 113, 113, 0.32)',
} as const;

/** Category tints for icon chips: a light foreground on a soft wash. */
export const tints = {
  teal: { fg: '#5EEAD4', bg: 'rgba(45, 212, 191, 0.14)' },
  violet: { fg: '#C4B5FD', bg: 'rgba(139, 92, 246, 0.15)' },
  indigo: { fg: '#A5B4FC', bg: 'rgba(99, 102, 241, 0.15)' },
  blue: { fg: '#93C5FD', bg: 'rgba(96, 165, 250, 0.14)' },
  cyan: { fg: '#67E8F9', bg: 'rgba(34, 211, 238, 0.13)' },
  green: { fg: '#6EE7B7', bg: 'rgba(52, 211, 153, 0.14)' },
  amber: { fg: '#FCD34D', bg: 'rgba(251, 191, 36, 0.13)' },
  pink: { fg: '#F9A8D4', bg: 'rgba(244, 114, 182, 0.13)' },
  rose: { fg: '#FDA4AF', bg: 'rgba(244, 63, 94, 0.13)' },
} as const;

export type TintName = keyof typeof tints;

/**
 * Midnight is a flat theme. These remain only for the orb and a few soft
 * washes; each value is valid for `experimental_backgroundImage`.
 */
export const gradients = {
  /** The agent orb: a lit mint core falling off into deep teal. */
  orb: `radial-gradient(circle at 35% 30%, ${palette.mint50} 0%, ${palette.teal300} 32%, ${palette.teal600} 72%, ${palette.teal900} 100%)`,
  accent: `linear-gradient(135deg, ${palette.teal400} 0%, ${palette.teal400} 100%)`,
  accentGlow:
    'linear-gradient(160deg, rgba(45, 212, 191, 0.10) 0%, rgba(45, 212, 191, 0.02) 55%, rgba(20, 27, 35, 0) 100%)',
  aurora: `linear-gradient(135deg, ${palette.teal300} 0%, ${palette.teal500} 100%)`,
  sheetTop:
    'linear-gradient(180deg, rgba(16, 22, 29, 1) 0%, rgba(16, 22, 29, 1) 100%)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 26,
  sheet: 28,
  pill: 999,
} as const;

export const typography = {
  display: {
    fontSize: 30,
    fontWeight: '700' as const,
    letterSpacing: -0.8,
    lineHeight: 36,
  },
  h1: {
    fontSize: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.5,
    lineHeight: 28,
  },
  h2: {
    fontSize: 20,
    fontWeight: '700' as const,
    letterSpacing: -0.4,
    lineHeight: 24,
  },
  title: {
    fontSize: 15,
    fontWeight: '600' as const,
    letterSpacing: -0.1,
    lineHeight: 20,
  },
  body: {
    fontSize: 15,
    fontWeight: '400' as const,
    lineHeight: 22,
  },
  caption: {
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 18,
  },
  micro: {
    fontSize: 11,
    fontWeight: '600' as const,
    letterSpacing: 0.8,
    lineHeight: 16,
  },
  mono: {
    fontSize: 12,
    fontFamily: 'monospace',
    lineHeight: 18,
  },
} as const;

export const shadows = {
  subtle: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.36,
    shadowRadius: 18,
    elevation: 8,
  },
  /** Kept for API compatibility; Midnight does not glow. */
  glow: {},
  /** Gentle lift for floating surfaces (composer, cards). */
  float: {
    boxShadow: '0px 10px 30px rgba(0, 0, 0, 0.42)',
  },
  sheet: {
    boxShadow: '0px -16px 40px rgba(0, 0, 0, 0.45)',
  },
} as const;

/** Solid teal fill for primary buttons. */
export const accentFill = {
  backgroundColor: colors.accent,
} as const;
