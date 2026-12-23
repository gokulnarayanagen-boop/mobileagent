/**
 * Telugu, Hindi and the other Indian scripts put signs above and below their
 * letters: in lines made for English those are cut off, so they get taller ones.
 */
import { isValidElement, type ReactNode } from 'react';
import { StyleSheet, type TextStyle } from 'react-native';

const INDIAN = /[\u0900-\u0dff]/;
const PER_SIZE = 1.62;

/** Whether there is Indian script in it, also in words inside words. */
export function hasIndian(children: ReactNode, deep = 0): boolean {
  if (typeof children === 'string') return INDIAN.test(children);
  if (Array.isArray(children)) return children.some(c => hasIndian(c, deep));
  return deep < 4 && isValidElement<{ children?: ReactNode }>(children) && hasIndian(children.props.children, deep + 1);
}

/** The taller line for this text, or null when the one it has will do. */
export function tallLine(style: TextStyle | null | undefined, children: ReactNode): TextStyle | null {
  if (!style?.lineHeight || !hasIndian(children)) return null;
  const need = Math.round((style.fontSize ?? 14) * PER_SIZE);
  return need > style.lineHeight ? { lineHeight: need } : null;
}

export const flat = (style: unknown): TextStyle => (StyleSheet.flatten(style as TextStyle) ?? {}) as TextStyle;
