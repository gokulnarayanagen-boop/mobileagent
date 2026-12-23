import React from 'react';
import { Text } from 'react-native';
import { hasIndian, tallLine } from '../src/ui/tall';

test('Telugu and Hindi get lines tall enough for the signs above and below', () => {
  expect(tallLine({ fontSize: 26, lineHeight: 32 }, 'అలారం పెట్టు')).toEqual({ lineHeight: 42 });
  expect(tallLine({ fontSize: 19, lineHeight: 27 }, ['ठीक है। ', <Text key="a">9</Text>])).toEqual({ lineHeight: 31 });
  // Words in bold inside the sentence count too.
  expect(hasIndian([<Text key="a"><Text>రవి</Text></Text>, ' owes you'])).toBe(true);
});

test('English keeps its own, and so does a line that is tall already', () => {
  expect(tallLine({ fontSize: 26, lineHeight: 32 }, 'Set an alarm ₹500')).toBeNull();
  expect(tallLine({ fontSize: 14, lineHeight: 30 }, 'రవి')).toBeNull();
  expect(tallLine({ fontSize: 14 }, 'రవి')).toBeNull();
});
