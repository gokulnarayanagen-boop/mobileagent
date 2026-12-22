/**
 * The look of the day screens: a block of colour that says one thing in big
 * words, and white space below it. Each place has its own colour, so where
 * you are is clear before reading a word.
 */
export const ink = '#042F2B';

export const day = {
  bg: '#FFFFFF',
  text: '#10201E',
  soft: '#3B4F4C',
  quiet: '#4C5F5C',
  line: '#E3EBE9',
  navLine: '#DCE6E3',
  chip: '#EDF3F1',
  edge: '#C9D6D3',
  ring: '#8A9C99',
  off: '#7C8E8B',
  // Places
  today: '#2DD4BF',
  people: '#FF9E86',
  money: '#FFD95A',
  plans: '#BDCFFF',
  you: '#E4EDEB',
  // To do something
  tomato: '#CF3A1B',
  tomatoDeep: '#A92C0E',
  tomatoWash: '#FFE4DC',
  tealDeep: '#0B7D70',
  tealInk: '#0B5C52',
  tealWash: '#DDF6F1',
  sunWash: '#FFEFB5',
  sunMid: '#FFE79A',
  blueDeep: '#2F55D4',
  blueWash: '#E8EEFF',
} as const;

export const night = {
  bg: '#0B1015',
  head: '#0F3F3A',
  card: '#1A232C',
  button: '#1C2530',
  line: '#26313D',
  text: '#EEF3F6',
  soft: '#A9B6C0',
  teal: '#5EEAD4',
  moon: '#E6FFFA',
  off: '#5B6B78',
} as const;

/** Behind initials: the same person always gets the same one. */
export const tintsFor = ['#FFD0C3', '#B5F0E7', '#D3DFFF', '#FFE79A', '#E3D7FF', '#CDEBC5'];
export function tintOf(name: string): string {
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return tintsFor[h % tintsFor.length];
}

/** Anek Latin, cut to the weights used (android/app/src/main/assets/fonts). */
export const face = {
  regular: 'AnekLatin-Regular',
  medium: 'AnekLatin-Medium',
  semi: 'AnekLatin-SemiBold',
  bold: 'AnekLatin-Bold',
  extra: 'AnekLatin-ExtraBold',
  head: 'AnekLatinHead-SemiBold',
} as const;

export type Face = keyof typeof face;

/** Side margin of every screen. */
export const GUTTER = 20;
/** On a tablet the page stays this narrow. */
export const PAGE = 620;
