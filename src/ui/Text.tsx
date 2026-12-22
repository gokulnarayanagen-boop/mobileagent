/** Text in Dex's own face on every screen: the weight asked for picks the cut. */
import React, { createContext, useContext } from 'react';
import { StyleSheet, Text as PlainText, TextInput as PlainInput, type TextInputProps, type TextProps, type TextStyle } from 'react-native';
import { face } from './day/look';

/** Words inside a sentence keep its face, unless they ask for a weight of their own. */
const Inside = createContext(false);

function cutOf(weight: TextStyle['fontWeight']): string {
  const w = weight === 'bold' ? 700 : Number(weight) || 400;
  return w >= 800 ? face.extra : w >= 700 ? face.bold : w >= 600 ? face.semi : w >= 500 ? face.medium : face.regular;
}

/** The file is already the right weight: asking Android for bold on top would thicken it twice. */
const faceFor = (style: TextProps['style'], inside: boolean): TextStyle | null => {
  const s = StyleSheet.flatten(style) ?? {};
  if (s.fontFamily || (inside && !s.fontWeight)) return null;
  return { fontFamily: cutOf(s.fontWeight), fontWeight: 'normal' };
};

export const Text: React.FC<TextProps & { ref?: React.Ref<React.ComponentRef<typeof PlainText>> }> = ({ style, children, ...rest }) => {
  const own = faceFor(style, useContext(Inside));
  return (
    <PlainText {...rest} style={own ? [style, own] : style}>
      <Inside.Provider value>{children}</Inside.Provider>
    </PlainText>
  );
};

export const TextInput: React.FC<TextInputProps & { ref?: React.Ref<React.ComponentRef<typeof PlainInput>> }> = ({ style, ...rest }) => {
  const own = faceFor(style, false);
  return <PlainInput {...rest} style={own ? [style, own] : style} />;
};
export type TextInput = React.ComponentRef<typeof PlainInput>;
