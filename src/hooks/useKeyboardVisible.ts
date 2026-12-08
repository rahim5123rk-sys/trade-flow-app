import {useEffect, useState} from 'react';
import {Keyboard, Platform} from 'react-native';

/**
 * Whether the software keyboard is currently on screen.
 *
 * Needed because a bottom action bar keeps its safe-area inset — roughly 34px
 * of home-indicator padding on a modern iPhone — even while the keyboard
 * covers that area entirely. The inset is then dead space pushing the bar's
 * buttons up into the content, and on the create screens it contributed to the
 * Save / Preview PDF bar sitting behind the keyboard.
 *
 * iOS reports `keyboardWillShow` early enough to animate with the keyboard;
 * Android only has `keyboardDidShow`.
 */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, () => setVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setVisible(false));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return visible;
}
