import React, { useEffect, useState } from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Check,
  Download,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react-native';
import type {
  PersonalizeTab,
  ResponseStyleId,
  RoutineItem,
  UserPreferences,
} from '../../types/ui';
import { BottomSheet, SegmentedControl } from '../components/Sheet';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { routineLook } from '../routineLook';
import { colors, tints } from '../theme';

interface PersonalizationSheetProps {
  visible: boolean;
  initialTab?: PersonalizeTab;
  preferences: UserPreferences;
  onUpdatePreferences: (next: Partial<UserPreferences>) => void;
  onAddMemory: (text: string) => void;
  onDeleteMemory: (id: string) => void;
  onAddRoutine: (routine: Omit<RoutineItem, 'id'>) => void;
  onDeleteRoutine: (id: string) => void;
  onRunRoutine: (routine: RoutineItem) => void;
  onResetDemoData: () => void;
  onRestoreSampleMemories?: () => void;
  /** Save chats, memories and settings to a file the user picks. */
  onExportBackup?: () => void;
  /** Merge a backup file back in. */
  onRestoreBackup?: () => void;
  onClose: () => void;
}

const STYLE_OPTIONS: Array<{ id: ResponseStyleId; title: string; desc: string }> = [
  { id: 'concise', title: 'Concise', desc: 'Short and direct, with no extra chatter' },
  { id: 'natural', title: 'Natural', desc: 'Balanced, conversational tone like a human assistant' },
  { id: 'executive', title: 'Executive', desc: 'Leads with what to do, then the key points' },
];

export const PersonalizationSheet: React.FC<PersonalizationSheetProps> = ({
  visible,
  initialTab = 'profile',
  preferences,
  onUpdatePreferences,
  onAddMemory,
  onDeleteMemory,
  onAddRoutine,
  onDeleteRoutine,
  onRunRoutine,
  onResetDemoData,
  onRestoreSampleMemories,
  onExportBackup,
  onRestoreBackup,
  onClose,
}) => {
  const [tab, setTab] = useState<PersonalizeTab>(initialTab);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(preferences.displayName);
  const [newMemory, setNewMemory] = useState('');
  const [showNewRoutine, setShowNewRoutine] = useState(false);
  const [routineName, setRoutineName] = useState('');
  const [routineInstructions, setRoutineInstructions] = useState('');
  const [routinePrompt, setRoutinePrompt] = useState('');

  useEffect(() => {
    if (visible) {
      setTab(initialTab);
      setEditingName(false);
    }
  }, [initialTab, visible]);

  const saveName = () => {
    const next = nameDraft.trim();
    if (next) onUpdatePreferences({ displayName: next });
    setEditingName(false);
  };

  const submitMemory = () => {
    const trimmed = newMemory.trim();
    if (!trimmed) return;
    onAddMemory(trimmed);
    setNewMemory('');
  };

  const submitRoutine = () => {
    if (!routineName.trim()) return;
    onAddRoutine({
      name: routineName.trim(),
      subtitle: routineInstructions.trim().slice(0, 60) || 'Your own way of working',
      instructions: routineInstructions.trim(),
      samplePrompt: routinePrompt.trim(),
    });
    setRoutineName('');
    setRoutineInstructions('');
    setRoutinePrompt('');
    setShowNewRoutine(false);
  };

  const confirmReset = () =>
    Alert.alert(
      'Start over?',
      'This deletes every chat, memory and setting on this phone. Reminders stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete everything', style: 'destructive', onPress: onResetDemoData },
      ],
    );

  const initial = (preferences.displayName.trim()[0] ?? 'M').toUpperCase();

  return (
    <BottomSheet
      visible={visible}
      title="Personalize"
      subtitle="Make MobileAgent yours"
      onClose={onClose}
      tall
      contentGap={20}>
      <SegmentedControl
        options={[
          { id: 'profile', label: 'You' },
          { id: 'routines', label: 'Routines' },
          { id: 'memory', label: 'Memory' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'profile' ? (
        <>
          <View style={styles.nameCard}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initial}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.eyebrow}>WHAT TO CALL YOU</Text>
              {editingName ? (
                <TextInput
                  style={styles.nameInput}
                  value={nameDraft}
                  onChangeText={setNameDraft}
                  autoFocus
                  selectTextOnFocus
                  returnKeyType="done"
                  onSubmitEditing={saveName}
                  onBlur={saveName}
                  selectionColor={colors.accentBright}
                  cursorColor={colors.accentBright}
                />
              ) : (
                <Text style={styles.name} numberOfLines={1}>
                  {preferences.displayName || 'Add your name'}
                </Text>
              )}
            </View>
            <TouchableOpacity
              accessibilityLabel={editingName ? 'Save name' : 'Edit name'}
              style={styles.editBtn}
              onPress={() => {
                if (editingName) {
                  saveName();
                } else {
                  setNameDraft(preferences.displayName);
                  setEditingName(true);
                }
              }}>
              {editingName ? (
                <Check size={15} color={colors.accentBright} />
              ) : (
                <Pencil size={14} color={colors.accentBright} />
              )}
              <Text style={styles.editText}>{editingName ? 'Save' : 'Edit'}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.block}>
            <Text style={styles.label}>REPLY STYLE</Text>
            {STYLE_OPTIONS.map(opt => {
              const selected = preferences.responseStyle === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  activeOpacity={0.8}
                  style={[styles.option, selected && styles.optionOn]}
                  onPress={() => onUpdatePreferences({ responseStyle: opt.id })}>
                  <View style={styles.flex}>
                    <Text style={styles.optTitle}>{opt.title}</Text>
                    <Text style={styles.optDesc}>{opt.desc}</Text>
                  </View>
                  <View style={[styles.radio, selected && styles.radioOn]}>
                    {selected ? <View style={styles.radioDot} /> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.block}>
            <Text style={styles.label}>CUSTOM INSTRUCTIONS</Text>
            <TextInput
              style={styles.textArea}
              value={preferences.customInstructions}
              onChangeText={customInstructions => onUpdatePreferences({ customInstructions })}
              placeholder="How should MobileAgent act and reply for you?"
              placeholderTextColor={colors.textDim}
              multiline
              textAlignVertical="top"
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
            />
            <Text style={styles.hint}>Example: keep replies to family warm and short.</Text>
          </View>

          {onExportBackup || onRestoreBackup ? (
            <View style={styles.block}>
              <Text style={styles.label}>BACKUP</Text>
              {onExportBackup ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  activeOpacity={0.8}
                  style={styles.option}
                  onPress={onExportBackup}>
                  <Download size={18} color={colors.accentBright} />
                  <View style={styles.flex}>
                    <Text style={styles.optTitle}>Save a backup</Text>
                    <Text style={styles.optDesc}>
                      Chats, memories, routines and settings in one file
                    </Text>
                  </View>
                </TouchableOpacity>
              ) : null}
              {onRestoreBackup ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  activeOpacity={0.8}
                  style={styles.option}
                  onPress={onRestoreBackup}>
                  <Upload size={18} color={colors.accentBright} />
                  <View style={styles.flex}>
                    <Text style={styles.optTitle}>Restore from a backup</Text>
                    <Text style={styles.optDesc}>
                      Adds it to what's here. Nothing is deleted.
                    </Text>
                  </View>
                </TouchableOpacity>
              ) : null}
              <Text style={styles.hint}>
                Keys and passwords are never put in the file.
              </Text>
            </View>
          ) : null}

          <TouchableOpacity style={styles.resetBtn} onPress={confirmReset}>
            <Text style={styles.resetText}>Delete all chats and start over</Text>
          </TouchableOpacity>
        </>
      ) : null}

      {tab === 'routines' ? (
        <View style={styles.block}>
          <Text style={styles.intro}>
            A routine sets how MobileAgent behaves. Pick one, or make your own.
          </Text>
          {preferences.routines.map(r => {
            const selected = preferences.activeRoutineId === r.id;
            const look = routineLook(r.id);
            const Icon = look.icon;
            return (
              <TouchableOpacity
                key={r.id}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                activeOpacity={0.8}
                style={[styles.option, selected && styles.optionOn]}
                onPress={() =>
                  selected && r.samplePrompt
                    ? onRunRoutine(r)
                    : onUpdatePreferences({ activeRoutineId: r.id })
                }>
                <View style={[styles.routineIcon, { backgroundColor: tints[look.tint].bg }]}>
                  <Icon size={19} color={tints[look.tint].fg} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.optTitle}>{r.name}</Text>
                  <Text style={styles.optDesc} numberOfLines={2}>
                    {r.subtitle}
                  </Text>
                </View>
                {selected ? (
                  <View style={styles.activeBadge}>
                    <Text style={styles.activeText}>Active</Text>
                  </View>
                ) : null}
                {!r.builtIn ? (
                  <TouchableOpacity
                    accessibilityLabel={`Delete ${r.name}`}
                    style={styles.trashBtn}
                    onPress={() =>
                      Alert.alert(`Delete ${r.name}?`, undefined, [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: () => onDeleteRoutine(r.id),
                        },
                      ])
                    }>
                    <Trash2 size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            );
          })}

          {showNewRoutine ? (
            <View style={styles.formCard}>
              <View style={styles.formHead}>
                <Text style={styles.formTitle}>New routine</Text>
                <TouchableOpacity
                  accessibilityLabel="Cancel new routine"
                  style={styles.trashBtn}
                  onPress={() => setShowNewRoutine(false)}>
                  <X size={17} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={styles.input}
                value={routineName}
                onChangeText={setRoutineName}
                placeholder="Name, like Evening wind-down"
                placeholderTextColor={colors.textDim}
                selectionColor={colors.accentBright}
                cursorColor={colors.accentBright}
              />
              <TextInput
                style={[styles.input, styles.inputTall]}
                value={routineInstructions}
                onChangeText={setRoutineInstructions}
                placeholder="How should it behave? e.g. Keep it calm, suggest Do Not Disturb"
                placeholderTextColor={colors.textDim}
                multiline
                textAlignVertical="top"
                selectionColor={colors.accentBright}
                cursorColor={colors.accentBright}
              />
              <TextInput
                style={styles.input}
                value={routinePrompt}
                onChangeText={setRoutinePrompt}
                placeholder="First thing to ask (optional)"
                placeholderTextColor={colors.textDim}
                selectionColor={colors.accentBright}
                cursorColor={colors.accentBright}
              />
              <TouchableOpacity
                style={[styles.solidBtn, !routineName.trim() && styles.dim]}
                disabled={!routineName.trim()}
                onPress={submitRoutine}>
                <Text style={styles.solidText}>Save routine</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={styles.dashedBtn} onPress={() => setShowNewRoutine(true)}>
              <Plus size={17} color={colors.accentBright} />
              <Text style={styles.dashedText}>New routine</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : null}

      {tab === 'memory' ? (
        <View style={styles.memBlock}>
          <Text style={styles.intro}>
            Things MobileAgent remembers in every chat · {preferences.memories.length} saved,
            only on this phone. Say “Remember that…” in any chat to add one, or
            “Forget…” to remove it.
          </Text>
          <View style={styles.useRow}>
            <Text style={styles.useText}>Use memories in replies</Text>
            <ToggleSwitch
              accessibilityLabel="Use memories in replies"
              value={preferences.memoryEnabled}
              onValueChange={memoryEnabled => onUpdatePreferences({ memoryEnabled })}
            />
          </View>
          <View style={styles.addRow}>
            <TextInput
              style={styles.pillInput}
              value={newMemory}
              onChangeText={setNewMemory}
              placeholder="Add something to remember…"
              placeholderTextColor={colors.textDim}
              returnKeyType="done"
              onSubmitEditing={submitMemory}
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
              accessibilityLabel="New memory"
            />
            <TouchableOpacity
              style={[styles.addBtn, !newMemory.trim() && styles.dim]}
              disabled={!newMemory.trim()}
              onPress={submitMemory}>
              <Text style={styles.solidText}>Add</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.memList}>
            {preferences.memories.length === 0 ? (
              <Text style={styles.memEmpty}>Nothing saved yet.</Text>
            ) : (
              preferences.memories.map((m, i) => (
                <View key={m.id} style={[styles.memRow, i > 0 && styles.memDivider]}>
                  <Sparkles size={15} color={colors.accentBright} />
                  <Text style={styles.memText}>{m.text}</Text>
                  <TouchableOpacity
                    accessibilityLabel={`Forget: ${m.text}`}
                    style={styles.memDelete}
                    onPress={() => onDeleteMemory(m.id)}>
                    <X size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
          {onRestoreSampleMemories ? (
            <TouchableOpacity style={styles.restoreBtn} onPress={onRestoreSampleMemories}>
              <Text style={styles.restoreText}>Restore sample memories</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nameCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.onAccent,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  name: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  nameInput: {
    paddingVertical: 2,
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
    borderBottomWidth: 1,
    borderBottomColor: colors.accentBorder,
  },
  editBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  editText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  block: {
    gap: 8,
  },
  label: {
    paddingHorizontal: 4,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionOn: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  optTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  optDesc: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: {
    borderColor: colors.accent,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
  textArea: {
    height: 96,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  hint: {
    paddingHorizontal: 4,
    fontSize: 12,
    color: colors.textMuted,
  },
  resetBtn: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  resetText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.statusDanger,
  },
  intro: {
    paddingHorizontal: 4,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  routineIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeBadge: {
    height: 22,
    paddingHorizontal: 9,
    borderRadius: 11,
    justifyContent: 'center',
    backgroundColor: 'rgba(45, 212, 191, 0.16)',
  },
  activeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.accentBright,
  },
  trashBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dashedBtn: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
  },
  dashedText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  formCard: {
    gap: 10,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.surface,
  },
  formHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  formTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  input: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    fontSize: 14,
    color: colors.textPrimary,
  },
  inputTall: {
    height: 84,
    paddingTop: 10,
  },
  solidBtn: {
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  solidText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.onAccent,
  },
  dim: {
    opacity: 0.45,
  },
  memBlock: {
    gap: 14,
  },
  useRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  useText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  addRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pillInput: {
    flex: 1,
    minWidth: 0,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    fontSize: 14,
    color: colors.textPrimary,
  },
  addBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  memList: {
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  memRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  memDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  memText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  memDelete: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memEmpty: {
    paddingVertical: 18,
    paddingHorizontal: 14,
    fontSize: 14,
    textAlign: 'center',
    color: colors.textMuted,
  },
  restoreBtn: {
    alignSelf: 'center',
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  restoreText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
