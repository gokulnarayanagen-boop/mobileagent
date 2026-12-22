import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bell,
  CalendarDays,
  Check,
  Mic,
  Plus,
  Square,
} from 'lucide-react-native';
import { PlansNativeApi } from '../../native/NativeBridges';
import { DeviceAgent } from '../../native/DeviceAgent';
import {
  getCalendarEvents,
  hasCalendarAccess,
  PlansStore,
  requestCalendarAccess,
  useReminders,
} from '../../plans/PlansStore';
import {
  durationLabel,
  formatTime,
  parseReminderRequest,
  repeatLabel,
  startOfDay,
  whenLabel,
} from '../../plans/timeParser';
import type { BriefSettings, CalendarEventItem, VoiceSettings } from '../../types/ui';
import { isTodoDone, todosForRange, TodoStore, useTodos, type TodoItem } from '../../plans/TodoStore';
import { MorningBriefCard } from '../components/MorningBriefCard';
import { TodoSection, useDayNote } from '../components/TodoSection';
import { startListening, type ListenSession } from '../../voice/VoiceService';
import { colors, tints } from '../theme';
import { BottomSheet, SegmentedControl, SmallButton } from '../components/Sheet';
import { Text, TextInput } from '../Text';

type Tab = 'today' | 'tomorrow' | 'upcoming';

interface PlansSheetProps {
  visible: boolean;
  voiceSettings: VoiceSettings;
  /** Open with the "Remind me to…" box focused. */
  focusAdd?: boolean;
  /** Morning brief settings. */
  brief?: BriefSettings;
  onChangeBrief?: (next: Partial<BriefSettings>) => void;
  /** To get a Whisper model, when the phone can't hear offline without one. */
  onOpenVoiceSettings?: () => void;
  onClose: () => void;
}

interface Row {
  key: string;
  kind: 'event' | 'reminder' | 'now';
  title: string;
  sub: string;
  top: string;
  bottom: string;
  at: number;
  done?: boolean;
  past?: boolean;
  reminderId?: string;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function rangeFor(tab: Tab): { start: number; end: number; label: string } {
  const today = startOfDay(new Date());
  const day = 86400000;
  if (tab === 'tomorrow') {
    const d = new Date(today.getTime() + day);
    return {
      start: d.getTime(),
      end: d.getTime() + day,
      label: `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`,
    };
  }
  if (tab === 'upcoming') {
    return { start: today.getTime() + 2 * day, end: today.getTime() + 9 * day, label: 'Next 7 days' };
  }
  return {
    start: today.getTime(),
    end: today.getTime() + day,
    label: `${DAY_NAMES[today.getDay()]}, ${today.getDate()} ${MONTHS[today.getMonth()]}`,
  };
}

function tabOf(day: number): Tab {
  if (day < rangeFor('today').end) return 'today';
  return day < rangeFor('tomorrow').end ? 'tomorrow' : 'upcoming';
}

export const PlansSheet: React.FC<PlansSheetProps> = ({
  visible,
  voiceSettings,
  focusAdd,
  brief,
  onChangeBrief,
  onOpenVoiceSettings,
  onClose,
}) => {
  const reminders = useReminders();
  const todos = useTodos();
  const [tab, setTab] = useState<Tab>('today');
  // On Upcoming there's no one day to assume, so a task without a day is for today.
  const todoDay = rangeFor(tab === 'tomorrow' ? 'tomorrow' : 'today').start;
  // Go where the new to-dos are, if none of them is on this tab.
  const showAdded = useCallback((items: TodoItem[]) => {
    const tabs = items.map(i => tabOf(i.day));
    if (tabs.length) setTab(t => (tabs.includes(t) ? t : tabs[0]));
  }, []);
  const note = useDayNote(visible, voiceSettings, todoDay, showAdded);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [calendarOn, setCalendarOn] = useState(false);
  const [calendarNames, setCalendarNames] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [listenPhase, setListenPhase] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const listening = listenPhase === 'listening';
  const [toast, setToast] = useState('');
  const [exactOk, setExactOk] = useState(true);
  const inputRef = useRef<TextInput | null>(null);
  const listenRef = useRef<ListenSession | null>(null);
  const listenGenRef = useRef(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const range = useMemo(() => rangeFor(tab), [tab]);

  const loadEvents = useCallback(async () => {
    const on = await hasCalendarAccess();
    setCalendarOn(on);
    if (!on) {
      setEvents([]);
      return;
    }
    const today = startOfDay(new Date()).getTime();
    const all = await getCalendarEvents(today, today + 9 * 86400000);
    setEvents(all);
    setCalendarNames(
      Array.from(new Set(all.map(e => e.calendarName).filter(Boolean) as string[])).slice(0, 3),
    );
  }, []);

  useEffect(() => {
    if (!visible) {
      listenGenRef.current += 1;
      listenRef.current?.cancel();
      listenRef.current = null;
      setListenPhase('idle');
      return;
    }
    PlansStore.refresh();
    TodoStore.load();
    loadEvents();
    PlansNativeApi.canScheduleExactAlarms().then(setExactOk).catch(() => {});
    if (focusAdd) {
      setTimeout(() => inputRef.current?.focus(), 350);
    }
  }, [focusAdd, loadEvents, visible]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // `reminders` is a dependency because ticking a reminder also ticks its to-do.
  const dayTodos = useMemo(
    () => todosForRange(todos, range.start, range.end),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todos, range, reminders],
  );

  const rows: Row[] = useMemo(() => {
    const now = Date.now();
    const multi = tab === 'upcoming';
    // A to-do with a time is shown once, in the to-do list.
    const inTodos = new Set(dayTodos.map(t => t.reminderId).filter(Boolean));
    const list: Row[] = [];
    for (const e of events) {
      if (e.startAt >= range.end || e.endAt <= range.start) continue;
      const d = new Date(e.startAt);
      list.push({
        key: `e_${e.id}`,
        kind: 'event',
        title: e.title,
        sub: e.calendarName ? `${e.calendarName} calendar` : 'Calendar',
        top: multi ? `${SHORT_DAYS[d.getDay()]} ${d.getDate()}` : e.allDay ? 'All day' : formatTime(e.startAt),
        bottom: multi
          ? e.allDay
            ? 'All day'
            : formatTime(e.startAt)
          : e.allDay
          ? ''
          : durationLabel(e.endAt - e.startAt),
        at: e.allDay ? Math.max(e.startAt, range.start) : e.startAt,
        past: e.endAt < now,
      });
    }
    for (const r of reminders) {
      if (r.dueAt < range.start || r.dueAt >= range.end || inTodos.has(r.id)) continue;
      const d = new Date(r.dueAt);
      list.push({
        key: `r_${r.id}`,
        kind: 'reminder',
        title: r.title,
        sub: r.prompt
          ? 'Task · Dex runs it and sends the answer'
          : r.sourceSessionId
          ? 'Reminder · made in chat'
          : 'Reminder',
        top: multi ? `${SHORT_DAYS[d.getDay()]} ${d.getDate()}` : formatTime(r.dueAt),
        bottom: multi ? formatTime(r.dueAt) : repeatLabel(r.repeat),
        at: r.dueAt,
        done: r.done,
        past: r.dueAt < now,
        reminderId: r.id,
      });
    }
    list.sort((a, b) => a.at - b.at);
    if (tab === 'today') {
      const idx = list.findIndex(x => x.at >= now);
      const marker: Row = {
        key: 'now',
        kind: 'now',
        title: '',
        sub: '',
        top: '',
        bottom: '',
        at: now,
      };
      if (idx === -1) list.push(marker);
      else list.splice(idx, 0, marker);
    }
    return list;
  }, [dayTodos, events, range, reminders, tab]);

  const leftCount =
    rows.filter(r => r.kind !== 'now' && !r.done && !r.past).length +
    dayTodos.filter(t => !isTodoDone(t)).length;

  const addFromText = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const parsed = parseReminderRequest(clean);
    const { item } = await PlansStore.add({
      title: parsed.title,
      dueAt: parsed.dueAt,
      repeat: parsed.repeat,
    });
    setDraft('');
    setToast(`Reminder set · ${whenLabel(item.dueAt)}`);
    const startToday = startOfDay(new Date()).getTime();
    const dayIdx = Math.floor((item.dueAt - startToday) / 86400000);
    setTab(dayIdx <= 0 ? 'today' : dayIdx === 1 ? 'tomorrow' : 'upcoming');
  };

  const addFromTextRef = useRef(addFromText);
  addFromTextRef.current = addFromText;

  const toggleListen = async () => {
    if (listenPhase === 'transcribing') return;
    if (listening) {
      setListenPhase('transcribing');
      listenRef.current?.finish();
      return;
    }
    listenRef.current?.cancel();
    listenRef.current = null;
    const gen = ++listenGenRef.current;
    setListenPhase('listening');
    const session = await startListening(
      { ...voiceSettings, sendOnPause: true },
      {
        onState: st => {
          if (!visibleRef.current || gen !== listenGenRef.current) return;
          if (st === 'transcribing') setListenPhase('transcribing');
          else if (st === 'listening') setListenPhase('listening');
          // "Say your day" took the microphone.
          else if (st === 'idle') setListenPhase('idle');
        },
        onPartial: t => {
          if (visibleRef.current && gen === listenGenRef.current) setDraft(t);
        },
        onFinal: t => {
          if (!visibleRef.current || gen !== listenGenRef.current) return;
          setListenPhase('idle');
          listenRef.current = null;
          const clean = t.trim();
          setDraft(clean);
          if (clean) {
            addFromTextRef.current(clean);
          } else {
            setToast('I didn’t catch that. Tap the mic to try again.');
          }
        },
        onError: msg => {
          if (!visibleRef.current || gen !== listenGenRef.current) return;
          setListenPhase('idle');
          listenRef.current = null;
          setToast(msg);
        },
      },
    );
    if (!visibleRef.current || gen !== listenGenRef.current) {
      session.cancel();
      return;
    }
    listenRef.current = session;
  };

  const confirmDelete = (row: Row) => {
    if (!row.reminderId) return;
    Alert.alert('Delete reminder?', row.title, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => PlansStore.remove(row.reminderId!),
      },
    ]);
  };

  return (
    <BottomSheet
      visible={visible}
      title="Plans"
      subtitle="To-dos, reminders and calendar together"
      onClose={onClose}
      tall
      contentGap={14}
      headerRight={
        <TouchableOpacity
          accessibilityLabel="Add a reminder"
          style={styles.addBtn}
          onPress={() => inputRef.current?.focus()}>
          <Plus size={20} color={colors.onAccent} strokeWidth={2.4} />
        </TouchableOpacity>
      }
      footer={
        <View style={styles.footer}>
          {!exactOk ? (
            <View style={styles.note}>
              <Bell size={16} color={colors.statusWarn} />
              <Text style={styles.noteText}>
                Reminders may ring a few minutes late.
              </Text>
              <SmallButton
                label="Fix"
                tone="warning"
                onPress={() => DeviceAgent.openSystemSetting('exact_alarms').catch(() => {})}
              />
            </View>
          ) : null}
          <View style={styles.note}>
            <CalendarDays size={16} color={tints.blue.fg} />
            <Text style={styles.noteText} numberOfLines={2}>
              {calendarOn ? (
                calendarNames.length > 0 ? (
                  <>
                    Showing{' '}
                    <Text style={styles.noteStrong}>{calendarNames.join(', ')}</Text>{' '}
                    {calendarNames.length > 1 ? 'calendars' : 'calendar'}
                  </>
                ) : (
                  'Calendar connected'
                )
              ) : (
                'Connect your calendar to see events here'
              )}
            </Text>
            {!calendarOn ? (
              <SmallButton
                label="Connect"
                tone="accent"
                onPress={async () => {
                  const ok = await requestCalendarAccess();
                  if (!ok) {
                    DeviceAgent.openSystemSetting('app_details').catch(() => {});
                  }
                  loadEvents();
                }}
              />
            ) : null}
          </View>
          <View style={styles.composer}>
            <View style={styles.composerIcon}>
              <Bell size={18} color={colors.statusWarn} />
            </View>
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={
                listenPhase === 'transcribing'
                  ? 'Transcribing…'
                  : listening
                    ? 'Listening…'
                    : 'Remind me to…'
              }
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
              returnKeyType="done"
              onSubmitEditing={() => addFromText(draft)}
            />
            {draft.trim() && listenPhase === 'idle' ? (
              <TouchableOpacity
                accessibilityLabel="Add reminder"
                style={styles.composerBtn}
                onPress={() => addFromText(draft)}>
                <Check size={19} color={colors.onAccent} strokeWidth={2.6} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                accessibilityLabel={listening ? 'Stop listening' : 'Say a reminder'}
                disabled={listenPhase === 'transcribing'}
                style={[styles.composerBtn, listenPhase === 'transcribing' && { opacity: 0.6 }]}
                onPress={toggleListen}>
                {listening ? (
                  <Square size={14} color={colors.onAccent} fill={colors.onAccent} />
                ) : (
                  <Mic size={19} color={colors.onAccent} strokeWidth={2.3} />
                )}
              </TouchableOpacity>
            )}
          </View>
          <Text style={styles.hint}>
            {toast || 'Say it naturally: “every Sunday at 6, call Mom”'}
          </Text>
        </View>
      }>
      <SegmentedControl<Tab>
        options={[
          { id: 'today', label: 'Today' },
          { id: 'tomorrow', label: 'Tomorrow' },
          { id: 'upcoming', label: 'Upcoming' },
        ]}
        value={tab}
        onChange={setTab}
      />
      <View style={styles.dayRow}>
        <Text style={styles.dayLabel}>{range.label}</Text>
        <Text style={[styles.leftText, leftCount === 0 && styles.leftTextDone]}>
          {leftCount === 0 ? 'All clear' : `${leftCount} left`}
        </Text>
      </View>
      <TodoSection
        items={dayTodos}
        note={note}
        day={todoDay}
        tab={tab}
        onAdded={showAdded}
        onOpenVoiceSettings={onOpenVoiceSettings}
      />
      <Text style={styles.scheduleLabel}>Reminders and calendar</Text>
      <View style={styles.list}>
        {rows.filter(r => r.kind !== 'now').length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Nothing planned</Text>
            <Text style={styles.emptySub}>
              Type or say a reminder below, or ask in chat: “remind me to call Mom at 7”.
            </Text>
          </View>
        ) : null}
        {rows.map(row => {
          if (row.kind === 'now') {
            if (rows.length === 1) return null;
            return (
              <View key="now" style={styles.nowRow}>
                <View style={styles.nowDot} />
                <Text style={styles.nowText}>Now · {formatTime(row.at)}</Text>
                <View style={styles.nowLine} />
              </View>
            );
          }
          const isReminder = row.kind === 'reminder';
          return (
            <TouchableOpacity
              key={row.key}
              activeOpacity={0.85}
              disabled={!isReminder}
              onLongPress={() => confirmDelete(row)}
              style={[styles.item, row.past && !isReminder && styles.itemPast]}>
              {isReminder ? (
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !!row.done }}
                  accessibilityLabel={`${row.done ? 'Mark not done' : 'Mark done'}: ${row.title}`}
                  style={styles.checkHit}
                  onPress={() => PlansStore.setDone(row.reminderId!, !row.done)}>
                  <View style={[styles.checkBox, row.done && styles.checkBoxOn]}>
                    {row.done ? (
                      <Check size={14} color={colors.onAccent} strokeWidth={3} />
                    ) : null}
                  </View>
                </TouchableOpacity>
              ) : (
                <View style={styles.checkHit}>
                  <View style={styles.eventIcon}>
                    <CalendarDays size={16} color={tints.blue.fg} />
                  </View>
                </View>
              )}
              <View style={styles.itemText}>
                <Text
                  style={[styles.itemTitle, (row.done || row.past) && styles.itemTitleDone]}
                  numberOfLines={1}>
                  {row.title}
                </Text>
                <Text style={styles.itemSub} numberOfLines={1}>
                  {row.sub}
                </Text>
              </View>
              <View style={styles.itemTime}>
                <Text
                  style={[
                    styles.itemTop,
                    isReminder && !row.done && !row.past && { color: colors.statusWarn },
                  ]}>
                  {row.top}
                </Text>
                {row.bottom ? <Text style={styles.itemBottom}>{row.bottom}</Text> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      {onChangeBrief ? <MorningBriefCard settings={brief ?? {}} onChange={onChangeBrief} /> : null}
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  dayRow: {
    height: 22,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  dayLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  scheduleLabel: {
    marginTop: 4,
    paddingHorizontal: 4,
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  leftText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  leftTextDone: {
    color: colors.textMuted,
  },
  list: {
    gap: 8,
  },
  nowRow: {
    height: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  nowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  nowText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.accentBright,
  },
  nowLine: {
    flex: 1,
    height: 1,
    backgroundColor: 'rgba(45, 212, 191, 0.40)',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingLeft: 6,
    paddingRight: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  itemPast: {
    opacity: 0.6,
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
    borderColor: 'rgba(166, 217, 209, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxOn: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  eventIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tints.blue.bg,
  },
  itemText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  itemTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  itemTitleDone: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  itemSub: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textMuted,
  },
  itemTime: {
    alignItems: 'flex-end',
    gap: 2,
  },
  itemTop: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  itemBottom: {
    fontSize: 11.5,
    color: colors.textMuted,
  },
  empty: {
    padding: 20,
    gap: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
    textAlign: 'center',
  },
  footer: {
    gap: 8,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.surfaceRecessed,
  },
  noteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  noteStrong: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 7,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  composerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.statusWarnSoft,
  },
  input: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 4,
    fontSize: 15.5,
    color: colors.textPrimary,
  },
  composerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  hint: {
    paddingHorizontal: 8,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
});
