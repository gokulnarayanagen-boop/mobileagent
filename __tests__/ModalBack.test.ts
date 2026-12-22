import { Keyboard, TextInput } from 'react-native';
import { backInModal } from '../src/ui/components/KeyboardPad';

let keyboard = false;
let typing = false;
let close: jest.Mock;

beforeEach(() => {
  close = jest.fn();
  TextInput.State.currentlyFocusedInput = jest.fn(() => (typing ? {} : null)) as never;
  jest.spyOn(Keyboard, 'isVisible').mockImplementation(() => keyboard);
  // Putting it away takes the cursor out of the box; Android tells about the keyboard a little later.
  jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {
    typing = false;
  });
});
afterEach(() => jest.restoreAllMocks());

test('the Back button puts the keyboard away first, and then closes the page', () => {
  keyboard = typing = true;
  backInModal(close)();
  expect(Keyboard.dismiss).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  backInModal(close)();
  expect(close).toHaveBeenCalledTimes(1);
});

test('with a cursor in the box but no keyboard, it closes the page', () => {
  keyboard = false;
  typing = true;
  backInModal(close)();
  expect(close).toHaveBeenCalledTimes(1);
});
