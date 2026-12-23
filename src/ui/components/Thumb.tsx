import React, { useEffect, useState } from 'react';
import { Image, type ImageStyle, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { ImageOff } from 'lucide-react-native';
import { PhoneFiles } from '../../native/PhoneFiles';
import { card as colors } from '../theme';

/** Small copies made in this run, so a row scrolled back does not blink. */
const made = new Map<string, string>();

/** The address of a small copy of a picture on this phone; null while it is being made, '' when it can't be. */
export function usePreview(path: string | undefined, side: number): string | null {
  const key = `${side}:${path ?? ''}`;
  const [got, setGot] = useState<{ key: string; uri: string } | null>(null);
  useEffect(() => {
    if (!path || made.has(key)) return;
    let gone = false;
    PhoneFiles.preview(path, side)
      .then(uri => {
        if (made.size > 300) made.clear();
        made.set(key, uri);
        if (!gone) setGot({ key, uri });
      })
      .catch(() => {
        if (!gone) setGot({ key, uri: '' });
      });
    return () => {
      gone = true;
    };
  }, [key, path, side]);
  return made.get(key) ?? (got?.key === key ? got.uri : null);
}

/** A picture on this phone, shown small. The photo itself is not loaded into the chat. */
export const Thumb: React.FC<{ path: string; side?: number; style: StyleProp<ImageStyle> }> = ({ path, side = 360, style }) => {
  const uri = usePreview(path, side);
  if (uri) return <Image source={{ uri }} style={[styles.box, style]} resizeMode="cover" accessibilityIgnoresInvertColors />;
  return <View style={[styles.box, styles.empty, style as StyleProp<ViewStyle>]}>{uri === '' ? <ImageOff size={18} color={colors.textMuted} /> : null}</View>;
};

const styles = StyleSheet.create({
  box: { backgroundColor: '#EDF3F1', borderRadius: 12 },
  empty: { alignItems: 'center', justifyContent: 'center' },
});
