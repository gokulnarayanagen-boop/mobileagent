import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Lock } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DexMesh } from '../../mesh/DexMesh';
import { colors } from '../theme';
import { BreathingMark } from './BreathingMark';
import { Text, TextInput } from '../Text';

interface WelcomeScreenProps {
  visible: boolean;
  /** Empty strings when skipped. */
  onDone: (names: { name: string; deviceName: string }) => void;
}

/** First open: what to call the user, and this device. */
export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ visible, onDone }) => {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [deviceName, setDeviceName] = useState('');

  // Start from the name the phone already has in Android's settings.
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    DexMesh.getLocalNetworkInfo()
      .then(info => {
        if (alive) setDeviceName(cur => cur || info.deviceName);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [visible]);

  const ready = name.trim().length > 0;
  const save = () => {
    if (ready) onDone({ name: name.trim(), deviceName: deviceName.trim() });
  };
  const skip = () => onDone({ name: '', deviceName: '' });

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={skip}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.inner,
            { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 },
          ]}>
          <View style={styles.mark}>
            <BreathingMark size={92} />
          </View>
          <Text style={styles.title}>Hi, I’m Dex</Text>
          <Text style={styles.sub}>Two quick things and you’re ready.</Text>

          <Text style={styles.label}>What should I call you?</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            placeholderTextColor={colors.textDim}
            accessibilityLabel="Your name"
            autoCapitalize="words"
            autoFocus
            maxLength={40}
            returnKeyType="done"
            onSubmitEditing={save}
            selectionColor={colors.accentBright}
            cursorColor={colors.accentBright}
          />

          <Text style={styles.label}>Name this device</Text>
          <TextInput
            style={styles.input}
            value={deviceName}
            onChangeText={setDeviceName}
            placeholder="For example, My phone"
            placeholderTextColor={colors.textDim}
            accessibilityLabel="Name for this device"
            autoCapitalize="words"
            maxLength={24}
            returnKeyType="done"
            onSubmitEditing={save}
            selectionColor={colors.accentBright}
            cursorColor={colors.accentBright}
          />
          <Text style={styles.hint}>Shown when you connect your phone and tablet.</Text>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            activeOpacity={0.85}
            style={[styles.button, !ready && styles.buttonOff]}
            onPress={save}>
            <Text style={styles.buttonText}>Continue</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={styles.skip} onPress={skip}>
            <Text style={styles.skipText}>Skip for now</Text>
          </TouchableOpacity>

          <View style={styles.privateRow}>
            <Lock size={13} color={colors.statusLive} strokeWidth={2.4} />
            <Text style={styles.privateText}>Saved only on this device. You can change both later.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  mark: { alignItems: 'center', marginBottom: 22 },
  title: { fontSize: 28, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  sub: { marginTop: 6, marginBottom: 18, fontSize: 15, color: colors.textSecondary, textAlign: 'center' },
  label: { marginTop: 16, marginBottom: 8, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  input: {
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    fontSize: 17,
    color: colors.textPrimary,
  },
  hint: { marginTop: 8, fontSize: 13, color: colors.textMuted },
  button: {
    marginTop: 26,
    minHeight: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentBright,
  },
  buttonOff: { opacity: 0.4 },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  skip: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  skipText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
  privateRow: { marginTop: 8, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7 },
  privateText: { flexShrink: 1, fontSize: 13, color: colors.textMuted },
});
