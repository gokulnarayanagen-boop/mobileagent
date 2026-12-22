import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Check, CircleDot, Home, Lightbulb, ScanEye, Share2, Sparkles, Type } from 'lucide-react-native';
import { AppLaunch } from '../../native/NativeBridges';
import { DeviceAgent } from '../../native/DeviceAgent';
import { colors } from '../theme';
import { BreathingMark } from '../components/BreathingMark';
import { ToggleSwitch } from '../components/ToggleSwitch';
import {
  BottomSheet,
  ListGroup,
  ListRow,
  Section,
  SmallButton,
  StatusPill,
} from '../components/Sheet';
import { Text } from '../Text';

interface ShortcutsSheetProps {
  visible: boolean;
  onClose: () => void;
}

export const ShortcutsSheet: React.FC<ShortcutsSheetProps> = ({ visible, onClose }) => {
  const [isAssistant, setIsAssistant] = useState(false);
  const [bubbleOn, setBubbleOn] = useState(false);
  const [hasAccessibility, setHasAccessibility] = useState(true);

  const refresh = useCallback(async () => {
    const [assistant, bubble, perms] = await Promise.all([
      AppLaunch.isDefaultAssistant().catch(() => false),
      AppLaunch.isBubbleShowing().catch(() => false),
      DeviceAgent.getPermissionStatus().catch(() => null),
    ]);
    setIsAssistant(assistant);
    setBubbleOn(bubble);
    setHasAccessibility(!!perms?.accessibility);
  }, []);

  useEffect(() => {
    if (!visible) return;
    refresh();
    // Coming back from Android settings: check again.
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh, visible]);

  const openAssistantSettings = () => {
    DeviceAgent.openSystemSetting('default_assistant').catch(() => {});
  };

  return (
    <BottomSheet
      visible={visible}
      title="Open it faster"
      subtitle="Reach Dex from any app"
      onClose={onClose}>
      <View style={[styles.hero, isAssistant && styles.heroDone]}>
        <BreathingMark size={84} />
        <View style={styles.heroText}>
          <Text style={styles.heroTitle}>Hold the home button</Text>
          <Text style={styles.heroSub}>
            Dex opens on top of whatever you're doing. Ask about the screen or give a
            command.
          </Text>
        </View>
        {isAssistant ? (
          <StatusPill label="You're all set" tone="success" icon={Check} />
        ) : (
          <StatusPill label="Not set up yet" tone="warning" dot />
        )}
        {isAssistant ? (
          <TouchableOpacity style={styles.secondaryBtn} onPress={openAssistantSettings}>
            <Text style={styles.secondaryText}>Change in Android settings</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.primaryBtn}
            onPress={openAssistantSettings}>
            <Text style={styles.primaryText}>Make it my assistant</Text>
          </TouchableOpacity>
        )}
        <Text style={styles.heroNote}>
          Opens Android settings. Choose Dex as the digital assistant app.
        </Text>
      </View>

      <Section label="ALL THE WAYS IN">
        <ListGroup>
          <ListRow
            icon={Home}
            tint="teal"
            title="Hold home button"
            subtitle="Opens over any app"
            right={
              isAssistant ? (
                <StatusPill label="Ready" tone="success" icon={Check} />
              ) : (
                <SmallButton label="Set up" tone="warning" onPress={openAssistantSettings} />
              )
            }
          />
          <ListRow
            icon={Share2}
            tint="blue"
            title="Share links, photos & PDFs"
            subtitle="Send articles, bills, receipts or documents from any app"
            right={<StatusPill label="Ready" tone="success" icon={Check} />}
          />
          <ListRow
            icon={Type}
            tint="amber"
            title="Select text → Ask Dex"
            subtitle="Highlight text in Chrome, Gmail or PDFs and tap Ask Dex"
            right={<StatusPill label="Ready" tone="success" icon={Check} />}
          />
          <ListRow
            icon={Sparkles}
            tint="green"
            title="Quick Settings & icon shortcuts"
            subtitle="Add the Ask Dex tile in Quick Settings or long-press the app icon"
            right={<StatusPill label="Ready" tone="success" icon={Check} />}
          />
          <ListRow
            icon={CircleDot}
            tint="violet"
            title="Floating bubble"
            subtitle="Tap it in any app and ask about the screen"
            right={
              <ToggleSwitch
                accessibilityLabel="Floating bubble"
                value={bubbleOn}
                onValueChange={async v => {
                  const on = await AppLaunch.setBubbleEnabled(v).catch(() => false);
                  setBubbleOn(on);
                  if (on) {
                    const perms = await DeviceAgent.getPermissionStatus().catch(() => null);
                    setHasAccessibility(!!perms?.accessibility);
                  }
                }}
              />
            }
          />
          {bubbleOn && !hasAccessibility ? (
            <ListRow
              icon={ScanEye}
              tint="amber"
              title="Screen reader is off"
              subtitle="Allow so Dex can read what's behind the bubble"
              right={
                <SmallButton
                  label="Allow"
                  tone="warning"
                  onPress={() => DeviceAgent.openSystemSetting('accessibility').catch(() => {})}
                />
              }
            />
          ) : null}
        </ListGroup>
      </Section>

      <View style={styles.tip}>
        <Lightbulb size={18} color={colors.statusWarn} />
        <Text style={styles.tipText}>
          <Text style={styles.tipStrong}>Try it: </Text>
          open any app, hold home, and say “Summarize this.”
        </Text>
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: 12,
    paddingTop: 20,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.surface,
  },
  heroDone: {
    borderColor: colors.statusLiveBorder,
  },
  heroText: {
    alignItems: 'center',
    gap: 6,
  },
  heroTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.textPrimary,
  },
  heroSub: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  primaryBtn: {
    alignSelf: 'stretch',
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.onAccent,
  },
  secondaryBtn: {
    alignSelf: 'stretch',
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  secondaryText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  heroNote: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
    textAlign: 'center',
  },
  tip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: colors.surfaceRecessed,
  },
  tipText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  tipStrong: {
    fontWeight: '600',
    color: colors.textPrimary,
  },
});
