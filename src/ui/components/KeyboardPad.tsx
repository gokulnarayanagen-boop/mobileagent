/**
 * Keeps its content above the keyboard.
 *
 * React Native's own view measures itself inside its parent, so a screen that
 * starts below the status bar ends up a little under the keyboard. It also
 * leaves a strip behind when the keyboard closes, because the "hide" event
 * names an edge that is short by the height of the system bars. This one
 * measures where it really is on the page, and is flat without a keyboard.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, TextInput, View, type LayoutChangeEvent, type ViewProps } from 'react-native';

export function useKeyboardUp(): boolean {
  const [up, setUp] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setUp(true)), Keyboard.addListener('keyboardDidHide', () => setUp(false))];
    return () => subs.forEach(s => s.remove());
  }, []);
  return up;
}

/**
 * For a Modal with boxes to type in: the Back button puts the keyboard away
 * first, and closes the page only when there is none, the way a Back swipe does.
 */
export const backInModal = (close: () => void) => () => {
  if (Keyboard.isVisible() && TextInput.State.currentlyFocusedInput()) Keyboard.dismiss();
  else close();
};

/** How much of a view that ends at `bottom` lies under a keyboard that starts at `keyboardTop`. */
export const underKeyboard = (bottom: number, keyboardTop: number | null): number => (keyboardTop === null ? 0 : Math.max(0, Math.round(bottom - keyboardTop)));

export const KeyboardPad: React.FC<ViewProps> = ({ style, onLayout, children, ...rest }) => {
  const box = useRef<View>(null);
  const top = useRef<number | null>(Keyboard.isVisible() ? Keyboard.metrics()?.screenY ?? null : null);
  const [pad, setPad] = useState(0);
  const measure = useCallback(() => {
    if (top.current === null) return setPad(0);
    // Not measureInWindow: on Android that one leaves out the status bar, and the keyboard's edge does not.
    box.current?.measure((_x, _y, _w, h, _pageX, pageY) => setPad(underKeyboard(pageY + h, top.current)));
  }, []);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', e => {
        top.current = e.endCoordinates.screenY;
        measure();
      }),
      Keyboard.addListener('keyboardDidHide', () => {
        top.current = null;
        measure();
      }),
    ];
    return () => subs.forEach(s => s.remove());
  }, [measure]);
  // Older phones make the window itself smaller: then there is nothing left to do.
  const laidOut = (e: LayoutChangeEvent) => {
    onLayout?.(e);
    if (top.current !== null) measure();
  };
  return (
    <View ref={box} {...rest} onLayout={laidOut} style={[style, pad > 0 && { paddingBottom: pad }]}>
      {children}
    </View>
  );
};
