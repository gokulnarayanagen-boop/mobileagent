/**
 * The to-do part of Plans: "Say your day" turns a spoken note into to-dos on
 * the phone, and the list under it can be ticked, edited and removed.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Bell, Check, Lock, Mic, Plus, Square, X } from 'lucide-react-native';
import { VoiceIO } from '../../native/NativeBridges';
import { noteLlm } from '../../plans/noteLlm';
import { isTodoDone, TodoStore, type TodoItem } from '../../plans/TodoStore';
import { todoSub } from '../../plans/planSurfaces';
import { splitIntoTodos, todosFromNote } from '../../plans/voiceTodos';
import type { VoiceSettings } from '../../types/ui';
import {
  LONG_NOTE_MS,
  startListening,
  type ListenErrorKind,
  type ListenSession,
} from '../../voice/VoiceService';
import { colors, tints } from '../theme';
import { SmallButton } from './Sheet';

type NotePhase = 'idle' | 'starting' | 'listening' | 'transcribing' | 'sorting';

export interface DayNote {
  phase: NotePhase;
  heard: string;
  level: number;
  elapsedMs: number;
  /** False with the phone's own recognizer, which stops at the first pause. */
  longNotes: boolean;
  added: { ids: string[]; transcript: string } | null;
  error: { message: string; needsWhisper: boolean } | null;
  toggle: () => void;
  undo: () => void;
  dismiss: () => void;
}

/**
 * Lives in the Plans sheet itself (not its content), so closing the sheet
 * halfway still saves what was said instead of throwing it away.
 */
export function useDayNote(
  visible: boolean,
  settings: VoiceSettings,
  /** Midnight of the day for tasks said without one. */
  day: number,
  onAdded: (items: TodoItem[]) => void,
): DayNote {
  const onAddedRef = useRef(onAdded);
  onAddedRef.current = onAdded;
  const [phase, setPhase] = useState<NotePhase>('idle');
  const [heard, setHeard] = useState('');
  const [level, setLevel] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [longNotes, setLongNotes] = useState(true);
  const [added, setAdded] = useState<DayNote['added']>(null);
  const [error, setError] = useState<DayNote['error']>(null);
  const sessionRef = useRef<ListenSession | null>(null);
  const genRef = useRef(0);
  const phaseRef = useRef<NotePhase>('idle');
  const go = useCallback((p: NotePhase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  useEffect(() => {
    if (phase !== 'listening') return;
    const from = Date.now();
    setElapsedMs(0);
    const t = setInterval(() => setElapsedMs(Date.now() - from), 500);
    return () => clearInterval(t);
  }, [phase]);

  const start = useCallback(async () => {
    const gen = ++genRef.current;
    const defaultDay = day;
    const live = () => gen === genRef.current;
    setHeard('');
    setLevel(0);
    setAdded(null);
    setError(null);
    setLongNotes(true);
    go('starting');
    const session = await startListening(
      settings,
      {
        onState: st => {
          if (!live()) return;
          if (st === 'listening' || st === 'transcribing') go(st);
          // Another microphone took over, or it ended without a result.
          else if (st === 'idle' && phaseRef.current !== 'sorting') go('idle');
        },
        onEngine: label => {
          if (live()) setLongNotes(/whisper/i.test(label));
        },
        onLevel: l => {
          if (live()) setLevel(l);
        },
        onPartial: t => {
          if (live()) setHeard(t);
        },
        onFinal: text => {
          if (!live()) return;
          sessionRef.current = null;
          setHeard(text);
          go('sorting');
          (async () => {
            VoiceIO.clearRecordings().catch(() => {});
            const drafts = await todosFromNote(text, noteLlm, { defaultDay });
            const items = drafts.length ? await TodoStore.addAll(drafts, { fromVoice: true }) : [];
            if (!live()) return;
            if (items.length) {
              setAdded({ ids: items.map(i => i.id), transcript: text });
              onAddedRef.current(items);
            } else {
              setError({ message: `I heard “${text}” but no task in it.`, needsWhisper: false });
            }
          })()
            .catch(() => {
              if (live()) setError({ message: 'Couldn’t save that. Try again.', needsWhisper: false });
            })
            .finally(() => {
              if (live()) go('idle');
            });
        },
        onError: (message: string, kind?: ListenErrorKind) => {
          if (!live()) return;
          sessionRef.current = null;
          setError({ message, needsWhisper: kind === 'unavailable' });
          go('idle');
        },
      },
      { longNote: true },
    );
    if (!live() || phaseRef.current === 'idle') {
      session.cancel();
      return;
    }
    sessionRef.current = session;
  }, [day, go, settings]);

  const toggle = useCallback(() => {
    const p = phaseRef.current;
    if (p === 'idle') start();
    else if (p === 'listening') sessionRef.current?.finish();
  }, [start]);

  // Closing Plans while talking keeps what was said so far.
  useEffect(() => {
    if (visible) return;
    if (phaseRef.current === 'listening') {
      sessionRef.current?.finish();
    } else if (phaseRef.current === 'starting') {
      genRef.current += 1;
      sessionRef.current?.cancel();
      sessionRef.current = null;
      go('idle');
    } else if (phaseRef.current === 'idle') {
      setError(null);
      setAdded(null);
    }
  }, [go, visible]);

  useEffect(
    () => () => {
      genRef.current += 1;
      sessionRef.current?.cancel();
    },
    [],
  );

  const undo = useCallback(() => {
    if (added) TodoStore.remove(added.ids).catch(() => {});
    setAdded(null);
  }, [added]);

  const dismiss = useCallback(() => {
    setAdded(null);
    setError(null);
  }, []);

  return { phase, heard, level, elapsedMs, longNotes, added, error, toggle, undo, dismiss };
}

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const TodoRow: React.FC<{ item: TodoItem }> = ({ item }) => {
  const done = isTodoDone(item);
  const [draft, setDraft] = useState<string | null>(null);
  const sub = todoSub(item);
  const late = !done && sub.startsWith('Left');
  const save = () => {
    if (draft !== null) TodoStore.rename(item.id, draft).catch(() => {});
    setDraft(null);
  };
  return (
    <View style={styles.row}>
      <TouchableOpacity
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={`${done ? 'Mark not done' : 'Mark done'}: ${item.text}`}
        style={styles.checkHit}
        onPress={() => TodoStore.setDone(item.id, !done)}>
        <View style={[styles.checkBox, done && styles.checkBoxOn]}>
          {done ? <Check size={14} color={colors.onAccent} strokeWidth={3} /> : null}
        </View>
      </TouchableOpacity>
      {draft === null ? (
        <TouchableOpacity
          style={styles.rowText}
          disabled={done}
          accessibilityHint="Edits this to-do"
          onPress={() => setDraft(item.text)}>
          <Text style={[styles.rowTitle, done && styles.rowTitleDone]} numberOfLines={3}>
            {item.text}
          </Text>
          {sub && !done ? (
            <View style={styles.subRow}>
              {item.dueAt && !late ? <Bell size={12} color={colors.statusWarn} /> : null}
              <Text style={[styles.rowSub, late && styles.rowSubLate]}>{sub}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      ) : (
        <TextInput
          autoFocus
          style={[styles.rowText, styles.rowInput]}
          accessibilityLabel="Edit to-do"
          value={draft}
          onChangeText={setDraft}
          onBlur={save}
          onSubmitEditing={save}
          returnKeyType="done"
          selectionColor={colors.accentBright}
          cursorColor={colors.accentBright}
        />
      )}
      <TouchableOpacity
        accessibilityLabel={`Remove: ${item.text}`}
        style={styles.removeHit}
        onPress={() => TodoStore.remove([item.id])}>
        <X size={16} color={colors.textDim} />
      </TouchableOpacity>
    </View>
  );
};

interface TodoSectionProps {
  items: TodoItem[];
  note: DayNote;
  /** Midnight of the day for typed to-dos that don't name one. */
  day: number;
  tab: 'today' | 'tomorrow' | 'upcoming';
  onAdded: (items: TodoItem[]) => void;
  onOpenVoiceSettings?: () => void;
}

export const TodoSection: React.FC<TodoSectionProps> = ({
  items,
  note,
  day,
  tab,
  onAdded,
  onOpenVoiceSettings,
}) => {
  const [typed, setTyped] = useState('');
  const { phase, added, error } = note;
  const listening = phase === 'listening';
  const working = phase === 'transcribing' || phase === 'sorting' || phase === 'starting';

  const addTyped = () => {
    const text = typed.trim();
    if (!text) return;
    setTyped('');
    const drafts = splitIntoTodos(text, new Date(), day);
    // Typed words are always a task, even when the rules don't see one.
    TodoStore.addAll(drafts.length ? drafts : [{ text, day }])
      .then(onAdded)
      .catch(() => {});
  };

  const title = listening
    ? `Listening · ${clock(note.elapsedMs)}`
    : phase === 'starting'
    ? 'Opening the microphone…'
    : phase === 'transcribing'
    ? 'Writing it down…'
    : phase === 'sorting'
    ? 'Sorting it into to-dos…'
    : tab === 'today'
    ? 'Say your day'
    : tab === 'tomorrow'
    ? 'Say your plans for tomorrow'
    : 'Say what’s coming up';
  const sub = listening
    ? note.heard
      ? `“${note.heard}${note.elapsedMs > 14000 ? '…' : ''}”`
      : note.longNotes
      ? `Take your time, pauses are fine. Up to ${LONG_NOTE_MS / 60000} minutes.`
      : 'Say it in one go: it stops when you pause.'
    : working
    ? 'This happens on your phone'
    : tab === 'upcoming'
    ? 'Name the day: “pay the rent on Friday, dentist Monday at 5”'
    : '“Call the bank, buy milk, gym at 6…” and I’ll make the list';

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.headTitle}>To-do</Text>
        <View style={styles.offline}>
          <Lock size={11} color={colors.textMuted} />
          <Text style={styles.offlineText}>Works offline, stays on this phone</Text>
        </View>
      </View>

        <TouchableOpacity
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={listening ? 'Finish and make the list' : title}
          disabled={working}
          style={[styles.voice, listening && styles.voiceOn]}
          onPress={note.toggle}>
          <View style={styles.micWrap}>
            {listening ? (
              <View
                pointerEvents="none"
                style={[styles.pulse, { transform: [{ scale: 1 + Math.min(1, note.level * 2) * 0.4 }] }]}
              />
            ) : null}
            <View style={[styles.mic, working && styles.micBusy]}>
              {listening ? (
                <Square size={14} color={colors.onAccent} fill={colors.onAccent} />
              ) : (
                <Mic size={20} color={colors.onAccent} strokeWidth={2.3} />
              )}
            </View>
          </View>
          <View style={styles.voiceText}>
            <Text style={styles.voiceTitle}>{title}</Text>
            <Text style={styles.voiceSub} numberOfLines={3}>
              {sub}
            </Text>
          </View>
        </TouchableOpacity>

      {added ? (
        <View style={styles.banner}>
          <View style={styles.voiceText}>
            <Text style={styles.bannerTitle}>
              Added {added.ids.length} {added.ids.length === 1 ? 'to-do' : 'to-dos'}
            </Text>
            <Text style={styles.voiceSub} numberOfLines={4}>
              You said: “{added.transcript}”
            </Text>
          </View>
          <SmallButton label="Undo" onPress={note.undo} />
          <SmallButton label="OK" tone="accent" onPress={note.dismiss} />
        </View>
      ) : null}

      {error ? (
        <View style={styles.banner}>
          <Text style={[styles.voiceSub, styles.voiceText]}>{error.message}</Text>
          {error.needsWhisper && onOpenVoiceSettings ? (
            <SmallButton label="Voice settings" tone="accent" onPress={onOpenVoiceSettings} />
          ) : (
            <SmallButton label="OK" onPress={note.dismiss} />
          )}
        </View>
      ) : null}

      <View style={styles.list}>
        {items.map((t, i) => (
          <View key={t.id} style={i > 0 && styles.rowLine}>
            <TodoRow item={t} />
          </View>
        ))}
        <View style={[styles.row, items.length > 0 && styles.rowLine]}>
          <View style={styles.checkHit}>
            <Plus size={18} color={colors.textMuted} />
          </View>
          <TextInput
            style={[styles.rowText, styles.rowInput]}
            accessibilityLabel="Type a to-do"
            value={typed}
            onChangeText={setTyped}
            placeholder="Type a to-do"
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.accentBright}
            cursorColor={colors.accentBright}
            returnKeyType="done"
            submitBehavior="submit"
            onSubmitEditing={addTyped}
          />
          {typed.trim() ? (
            <TouchableOpacity accessibilityLabel="Add to-do" style={styles.removeHit} onPress={addTyped}>
              <Check size={18} color={colors.accentBright} strokeWidth={2.6} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  headTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  offlineText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  voice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.accentDeepBorder,
    backgroundColor: colors.accentSofter,
  },
  voiceOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accentDeep,
  },
  micWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(45, 212, 191, 0.28)',
  },
  mic: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  micBusy: {
    opacity: 0.5,
  },
  voiceText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  voiceTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  voiceSub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.surfaceRecessed,
  },
  bannerTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: tints.green.fg,
  },
  list: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingLeft: 6,
    paddingRight: 4,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  checkHit: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: 'rgba(148, 163, 184, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  rowTitleDone: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rowSub: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textMuted,
  },
  rowSubLate: {
    color: colors.statusWarn,
  },
  rowInput: {
    minHeight: 44,
    paddingHorizontal: 0,
    fontSize: 15,
    color: colors.textPrimary,
  },
  removeHit: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
