/**
 * The dark side of Dex: the chat and the settings sheets, in the deep teal of
 * the day screens (src/ui/day/look.ts), with one bright teal accent.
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
  // Deep teal neutrals: the ink of the day screens
  bg: palette.ink950,
  bgElevated: '#083A35',
  surface: '#0D4A44',
  surfaceRaised: '#14554E',
  surfaceRecessed: '#032824',
  surfaceSubtle: 'rgba(166, 217, 209, 0.07)',
  track: '#1B5F57',
  backdrop: 'rgba(2, 20, 18, 0.72)',
  handle: 'rgba(166, 217, 209, 0.38)',

  // Hairline borders
  border: 'rgba(166, 217, 209, 0.16)',
  borderSubtle: 'rgba(166, 217, 209, 0.10)',
  borderStrong: 'rgba(166, 217, 209, 0.28)',
  borderDashed: 'rgba(166, 217, 209, 0.32)',

  // Accent (primary actions, selection, focus)
  accent: palette.teal400,
  accentBright: palette.teal300,
  accentSoft: 'rgba(45, 212, 191, 0.18)',
  accentSofter: 'rgba(45, 212, 191, 0.10)',
  accentBorder: 'rgba(45, 212, 191, 0.40)',
  accentDeep: '#0F5A52',
  accentDeepBorder: 'rgba(45, 212, 191, 0.30)',
  onAccent: palette.ink950,
  highlight: palette.teal300,

  // Neutral light foreground (kept for neutral status dots)
  silver: '#A6D9D1',

  // Typography
  textPrimary: '#F6FDFB',
  textSecondary: '#D0EBE6',
  textMuted: '#A6D9D1',
  textDim: '#86B5AD',

  // Functional status
  statusLive: '#4ADEA6',
  statusLiveSoft: 'rgba(52, 211, 153, 0.18)',
  statusLiveBorder: 'rgba(52, 211, 153, 0.36)',
  statusWarn: '#FFD95A',
  statusWarnSoft: 'rgba(255, 217, 90, 0.16)',
  statusWarnBorder: 'rgba(255, 217, 90, 0.36)',
  statusDanger: '#FFB3A0',
  statusDangerSoft: 'rgba(255, 158, 134, 0.18)',
  statusDangerBorder: 'rgba(255, 158, 134, 0.40)',
};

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

/** The white cards Dex puts in a chat: a draft to send, a list, a reminder. */
export const card: Record<keyof typeof colors, string> = {
  ...colors,
  surface: '#FFFFFF',
  surfaceRaised: '#EDF3F1',
  surfaceRecessed: '#F1F5F4',
  surfaceSubtle: '#F1F5F4',
  track: '#D5E2DF',
  border: '#DCE6E3',
  borderSubtle: '#E3EBE9',
  borderStrong: '#C9D6D3',
  accent: '#0B7D70',
  accentBright: '#0B5C52',
  accentSoft: '#DDF6F1',
  accentSofter: '#E8F7F4',
  accentBorder: '#9ED9CF',
  onAccent: '#FFFFFF',
  textPrimary: '#10201E',
  textSecondary: '#3B4F4C',
  textMuted: '#4C5F5C',
  textDim: '#7C8E8B',
  statusLive: '#1B7A3E',
  statusLiveSoft: '#DFF3E4',
  statusWarn: '#8A5A00',
  statusWarnSoft: '#FFEFB5',
  statusWarnBorder: '#F0C94A',
  statusDanger: '#A92C0E',
  statusDangerSoft: '#FFE4DC',
  statusDangerBorder: '#F3B7A6',
};

export const cardTints: Record<keyof typeof tints, { fg: string; bg: string }> = {
  teal: { fg: '#0B5C52', bg: '#DDF6F1' },
  violet: { fg: '#6D3FC0', bg: '#EDE5FF' },
  indigo: { fg: '#3F4BC4', bg: '#E4E7FF' },
  blue: { fg: '#2F55D4', bg: '#E8EEFF' },
  cyan: { fg: '#0B6E88', bg: '#DCF3F9' },
  green: { fg: '#1B7A3E', bg: '#DFF3E4' },
  amber: { fg: '#8A5A00', bg: '#FFEFB5' },
  pink: { fg: '#B0246E', bg: '#FDE3F0' },
  rose: { fg: '#A92C0E', bg: '#FFE4DC' },
};

export type TintName = keyof typeof tints;

/**
 * The theme is flat. These remain only for the orb and a few soft
 * washes; each value is valid for `experimental_backgroundImage`.
 */
export const gradients = {
  /** The agent orb: a lit mint core falling off into deep teal. */
  orb: `radial-gradient(circle at 35% 30%, ${palette.mint50} 0%, ${palette.teal300} 32%, ${palette.teal600} 72%, ${palette.teal900} 100%)`,
  accent: `linear-gradient(135deg, ${palette.teal400} 0%, ${palette.teal400} 100%)`,
  accentGlow:
    'linear-gradient(160deg, rgba(45, 212, 191, 0.10) 0%, rgba(45, 212, 191, 0.02) 55%, rgba(13, 74, 68, 0) 100%)',
  aurora: `linear-gradient(135deg, ${palette.teal300} 0%, ${palette.teal500} 100%)`,
  sheetTop:
    'linear-gradient(180deg, rgba(8, 58, 53, 1) 0%, rgba(8, 58, 53, 1) 100%)',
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
  /** Kept for API compatibility; nothing glows. */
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
