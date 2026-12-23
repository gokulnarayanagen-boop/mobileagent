/** What a payment was for: the likely kinds first, the rest behind "More". */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CATEGORIES, type ExpenseCategory } from '../../day/shops';
import { day as look, ink } from './look';
import { Tap, Txt } from './parts';

const FIRST = 5;

export const KindPicker: React.FC<{ value: ExpenseCategory | null; onPick: (c: ExpenseCategory) => void }> = ({ value, onPick }) => {
  const [all, setAll] = useState(false);
  // Where the picked one stands does not change while choosing.
  const [lead] = useState(value);
  const order = lead ? [lead, ...CATEGORIES.filter(c => c !== lead)] : [...CATEGORIES];
  const shown = all ? order : order.filter((c, i) => i < FIRST || c === value);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="What was it for?" style={styles.wrap}>
      {shown.map(c => {
        const on = c === value;
        return (
          <Tap key={c} label={c} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onPick(c)} style={[styles.chip, on && styles.on]}>
            <Txt w="semi" s={16} l={20} c={on ? '#FFFFFF' : look.text}>{c}</Txt>
          </Tap>
        );
      })}
      {all ? null : <Tap label="More kinds" onPress={() => setAll(true)} style={[styles.chip, styles.more]}><Txt w="semi" s={16} l={20} c={look.tealInk}>More</Txt></Tap>}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: look.chip },
  on: { backgroundColor: ink },
  more: { backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: look.edge },
});
