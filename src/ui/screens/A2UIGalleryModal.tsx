import React, { useCallback, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { RotateCcw } from 'lucide-react-native';
import { A2UISurfaceView } from '../../a2ui/A2UIRenderer';
import { applyA2UIMessages, setByPointer } from '../../a2ui/engine';
import type { A2UISurface, A2UIUserAction } from '../../a2ui/types';
import {
  A2UI_PRESETS,
  type A2UIPresetId,
  createPresetMessages,
} from '../../demo/a2uiPresets';
import { BottomSheet } from '../components/Sheet';
import { colors, typography } from '../theme';
import { Text } from '../Text';

interface A2UIGalleryModalProps {
  visible: boolean;
  onClose: () => void;
}

function buildInitialSurfaces(): Record<string, A2UISurface> {
  let acc: Record<string, A2UISurface> = {};
  for (const preset of A2UI_PRESETS) {
    const surfaceId = `lab_${preset.id}`;
    acc = applyA2UIMessages(acc, createPresetMessages(preset.id, surfaceId));
  }
  return acc;
}

export const A2UIGalleryModal: React.FC<A2UIGalleryModalProps> = ({
  visible,
  onClose,
}) => {
  const [selectedPreset, setSelectedPreset] =
    useState<A2UIPresetId>('unread_digest');
  const [surfaces, setSurfaces] = useState<Record<string, A2UISurface>>(() =>
    buildInitialSurfaces(),
  );
  const [actionLog, setActionLog] = useState<A2UIUserAction[]>([]);

  const currentSurfaceId = `lab_${selectedPreset}`;
  const currentSurface = surfaces[currentSurfaceId];
  const currentMeta = useMemo(
    () => A2UI_PRESETS.find(p => p.id === selectedPreset),
    [selectedPreset],
  );

  const handleReset = useCallback(() => {
    setSurfaces(prev =>
      applyA2UIMessages(
        prev,
        createPresetMessages(selectedPreset, currentSurfaceId),
      ),
    );
  }, [currentSurfaceId, selectedPreset]);

  const handleDataChange = useCallback(
    (surfaceId: string, path: string, value: unknown) => {
      setSurfaces(prev => {
        const target = prev[surfaceId];
        if (!target) return prev;
        return {
          ...prev,
          [surfaceId]: {
            ...target,
            dataModel: setByPointer(target.dataModel, path, value),
            lastUpdated: Date.now(),
          },
        };
      });
    },
    [],
  );

  const handleAction = useCallback((userAction: A2UIUserAction) => {
    setActionLog(prev => [userAction, ...prev].slice(0, 8));
    const { surfaceId, name } = userAction.action;

    if (name === 'confirm_send_message') {
      setSurfaces(prev =>
        applyA2UIMessages(prev, [
          {
            updateDataModel: {
              surfaceId,
              path: '/status',
              value: 'Sent ✓',
            },
          },
        ]),
      );
    } else if (name === 'cancel_action') {
      setSurfaces(prev =>
        applyA2UIMessages(prev, [
          {
            updateDataModel: {
              surfaceId,
              path: '/status',
              value: 'Cancelled',
            },
          },
        ]),
      );
    } else if (name === 'start_timer') {
      setSurfaces(prev =>
        applyA2UIMessages(prev, [
          {
            updateDataModel: {
              surfaceId,
              path: '/status',
              value: `Running · ${String(userAction.action.context.duration ?? '10m')}`,
            },
          },
        ]),
      );
    } else if (name === 'approve_ui_step') {
      setSurfaces(prev =>
        applyA2UIMessages(prev, [
          {
            updateDataModel: {
              surfaceId,
              path: '/step',
              value: 'Completed ✓',
            },
          },
        ]),
      );
    }
  }, []);

  return (
    <BottomSheet
      visible={visible}
      title="Widget Lab"
      subtitle="Try the interactive cards Dex can show"
      onClose={onClose}
      tall
      contentGap={14}
      headerRight={
        <TouchableOpacity
          accessibilityLabel="Reset this card"
          style={styles.iconBtn}
          onPress={handleReset}>
          <RotateCcw size={16} color={colors.textPrimary} />
        </TouchableOpacity>
      }>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.presetScroll}
        contentContainerStyle={styles.presetRow}>
        {A2UI_PRESETS.map(preset => {
          const active = preset.id === selectedPreset;
          return (
            <TouchableOpacity
              key={preset.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.presetPill, active && styles.presetPillActive]}
              onPress={() => setSelectedPreset(preset.id)}>
              <Text style={[styles.presetLabel, active && styles.presetLabelActive]}>
                {preset.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {currentMeta ? <Text style={styles.presetDesc}>{currentMeta.description}</Text> : null}

      {currentSurface ? (
        <A2UISurfaceView
          surface={currentSurface}
          showInspectorToggle
          onAction={handleAction}
          onDataChange={handleDataChange}
        />
      ) : null}

      <View style={styles.logCard}>
        <View style={styles.logHeader}>
          <Text style={styles.logTitle}>WHAT THE CARD SENT</Text>
          {actionLog.length > 0 ? (
            <TouchableOpacity hitSlop={10} onPress={() => setActionLog([])}>
              <Text style={styles.clearText}>Clear</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {actionLog.length === 0 ? (
          <Text style={styles.emptyLog}>
            Tap a button on the card to see the action it sends to the agent.
          </Text>
        ) : (
          actionLog.map((entry, idx) => (
            <View key={`${entry.action.timestamp}_${idx}`} style={styles.logEntry}>
              <Text style={styles.logActionName}>
                {entry.action.name} · {entry.action.surfaceId}
              </Text>
              <Text style={styles.logPayload}>
                {JSON.stringify(entry.action.context, null, 2)}
              </Text>
            </View>
          ))
        )}
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  presetScroll: {
    flexGrow: 0,
    marginHorizontal: -16,
  },
  presetRow: {
    gap: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  presetPill: {
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  presetPillActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  presetLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  presetLabelActive: {
    fontWeight: '700',
    color: colors.onAccent,
  },
  presetDesc: {
    paddingHorizontal: 4,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  logCard: {
    gap: 8,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  logTitle: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.accentBright,
  },
  emptyLog: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  logEntry: {
    gap: 4,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surfaceRecessed,
  },
  logActionName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  logPayload: {
    ...typography.mono,
    fontSize: 11,
    color: colors.textSecondary,
  },
});
