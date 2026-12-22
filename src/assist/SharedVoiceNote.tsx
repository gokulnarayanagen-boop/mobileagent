/**
 * A voice note shared from WhatsApp, Telegram or a recorder app: written down
 * by Whisper on the phone, then offered as to-dos. Nothing is added until the
 * user says so, and the audio copy is deleted as soon as it has been read.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Check, Lock, X } from 'lucide-react-native';
import { Files } from '../native/Files';
import { AppLaunch } from '../native/NativeBridges';
import { noteLlm } from '../plans/noteLlm';
import { TodoStore } from '../plans/TodoStore';
import { whenLabel, dayLabel } from '../plans/timeParser';
import { todosFromNote, type TodoDraft } from '../plans/voiceTodos';
import { loadPersistedState } from '../storage/localStore';
import { SmallButton } from '../ui/components/Sheet';
import { colors } from '../ui/theme';
import { DEFAULT_VOICE_SETTINGS, NoWhisperError, transcribeVoiceNote } from '../voice/VoiceService';
import { Text } from '../ui/Text';

type Step = 'reading' | 'sorting' | 'review' | 'added' | 'error';

function draftSub(d: TodoDraft): string {
  if (d.dueAt) return `Reminder · ${whenLabel(d.dueAt)}`;
  const label = dayLabel(d.day);
  return label === 'Today' ? '' : label;
}

export const SharedVoiceNote: React.FC<{ path: string; onClose: () => void }> = ({ path, onClose }) => {
  const [step, setStep] = useState<Step>('reading');
  const [text, setText] = useState('');
  const [cut, setCut] = useState(false);
  const [drafts, setDrafts] = useState<TodoDraft[]>([]);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [error, setError] = useState({ message: '', needsWhisper: false });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const saved = await loadPersistedState().catch(() => null);
        const note = await transcribeVoiceNote(path, {
          ...DEFAULT_VOICE_SETTINGS,
          ...(saved?.voiceSettings ?? {}),
        });
        if (!alive.current) return;
        if (!note.text) {
          setError({ message: 'I couldn’t hear any words in that note.', needsWhisper: false });
          setStep('error');
          return;
        }
        setText(note.text);
        setCut(note.cut);
        setStep('sorting');
        const list = await todosFromNote(note.text, noteLlm);
        if (!alive.current) return;
        setDrafts(list);
        setStep('review');
      } catch (e) {
        if (!alive.current) return;
        setError({
          message: e instanceof Error ? e.message : 'That voice note couldn’t be read.',
          needsWhisper: e instanceof NoWhisperError,
        });
        setStep('error');
      } finally {
        Files.deleteAttachment(path).catch(() => {});
      }
    })();
    return () => {
      alive.current = false;
    };
  }, [path]);

  const chosen = drafts.filter((_, i) => !off.has(i));

  const add = useCallback(async () => {
    await TodoStore.addAll(chosen, { fromVoice: true });
    if (alive.current) setStep('added');
  }, [chosen]);

  const flip = (i: number) =>
    setOff(prev => {
      const next = new Set(prev);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  const title =
    step === 'reading'
      ? 'Listening to the note…'
      : step === 'sorting'
      ? 'Finding the to-dos…'
      : step === 'added'
      ? `Added ${chosen.length} ${chosen.length === 1 ? 'to-do' : 'to-dos'}`
      : step === 'error'
      ? 'Couldn’t read it'
      : drafts.length
      ? `${drafts.length} ${drafts.length === 1 ? 'to-do' : 'to-dos'} in this note`
      : 'No to-dos in this note';

  return (
    <>
      <View style={styles.handleRow}>
        <View style={styles.handle} />
      </View>
      <View style={styles.head}>
        <View style={styles.grow}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>
            {step === 'error'
              ? error.message
              : step === 'review' && drafts.length
              ? 'Untick anything you don’t want'
              : 'Voice note'}
          </Text>
        </View>
        {step === 'reading' || step === 'sorting' ? <ActivityIndicator color={colors.accent} /> : null}
        <TouchableOpacity accessibilityLabel="Close" style={styles.close} onPress={onClose}>
          <X size={18} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      {step !== 'error' && step !== 'reading' ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
          {drafts.length ? (
            <View style={styles.list}>
              {(step === 'added' ? chosen : drafts).map((d, i) => {
                const on = step === 'added' || !off.has(i);
                const sub = draftSub(d);
                return (
                  <TouchableOpacity
                    key={`${i}_${d.text}`}
                    disabled={step === 'added'}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={[styles.row, i > 0 && styles.rowLine]}
                    onPress={() => flip(i)}>
                    <View style={[styles.box, on && styles.boxOn]}>
                      {on ? <Check size={14} color={colors.onAccent} strokeWidth={3} /> : null}
                    </View>
                    <View style={styles.grow}>
                      <Text style={[styles.rowTitle, !on && styles.rowOff]}>{d.text}</Text>
                      {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          <Text selectable style={styles.said}>
            “{text}”{cut ? '\n\nOnly the first 10 minutes were read.' : ''}
          </Text>
        </ScrollView>
      ) : null}

      <View style={styles.actions}>
        {step === 'review' && drafts.length ? (
          <SmallButton
            label={`Add ${chosen.length} to my list`}
            tone="solid"
            disabled={!chosen.length}
            onPress={add}
          />
        ) : null}
        {step === 'review' ? (
          <SmallButton label="Open text in chat" onPress={() => AppLaunch.openMainApp(text).catch(() => {})} />
        ) : null}
        {step === 'added' ? (
          <>
            <SmallButton
              label="Open Plans"
              tone="solid"
              onPress={() => AppLaunch.openMainApp(undefined, 'plans').catch(() => {})}
            />
            <SmallButton label="Done" onPress={onClose} />
          </>
        ) : null}
        {step === 'error' ? (
          error.needsWhisper ? (
            <SmallButton
              label="Open Voice settings"
              tone="solid"
              onPress={() => AppLaunch.openMainApp(undefined, 'voice').catch(() => {})}
            />
          ) : (
            <SmallButton label="Close" onPress={onClose} />
          )
        ) : null}
      </View>
      <View style={styles.privacy}>
        <Lock size={12} color={colors.textMuted} />
        <Text style={styles.privacyText}>Read on your phone. The audio copy is deleted right after.</Text>
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  handleRow: {
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.handle,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
  },
  grow: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  sub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  scroll: {
    flexGrow: 0,
    maxHeight: 420,
  },
  body: {
    gap: 12,
  },
  list: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: 'rgba(166, 217, 209, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  rowOff: {
    color: colors.textMuted,
  },
  rowSub: {
    fontSize: 12.5,
    color: colors.statusWarn,
  },
  said: {
    paddingHorizontal: 4,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  privacy: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  privacyText: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
