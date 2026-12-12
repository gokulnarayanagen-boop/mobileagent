import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bell,
  Check,
  ChevronRight,
  Cpu,
  History,
  MessageSquare,
  Mic,
  Pencil,
  Pin,
  PinOff,
  Search,
  ShieldCheck,
  Share2,
  Smartphone,
  SquarePen,
  Trash2,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import type {
  ActiveSheet,
  ChatSession,
  UserPreferences,
} from '../../types/ui';
import { colors, tints, type TintName } from '../theme';
import { BreathingMark } from './BreathingMark';

interface HistoryDrawerProps {
  visible: boolean;
  /** 'drawer' = animated slide-over Modal on phones; 'sidebar' = persistent left pane on tablets. */
  mode?: 'drawer' | 'sidebar';
  topInset: number;
  bottomInset: number;
  sessions: ChatSession[];
  activeSessionId: string;
  preferences: UserPreferences;
  loadedModelName: string | null;
  /** The model being loaded now, 0–1. */
  modelLoading?: { name: string; progress: number } | null;
  permissionsReadyCount: number;
  permissionsTotalCount: number;
  /** Reminders still to come today, shown on the Plans tile. */
  plansLeftToday?: number;
  onClose: () => void;
  onSelectSession: (sessionId: string) => void;
  onTogglePinSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, newTitle: string) => void;
  onDeleteSession: (sessionId: string) => void;
  /** Share the chat as text through the Android share sheet. */
  onShareSession?: (sessionId: string) => void;
  onNewChat: () => void;
  onOpenPersonalize: () => void;
  onOpenModels: () => void;
  onOpenAccess: () => void;
  onOpenSheet?: (sheet: ActiveSheet) => void;
}

const STYLE_LABELS: Record<UserPreferences['responseStyle'], string> = {
  concise: 'Concise',
  natural: 'Natural',
  executive: 'Executive',
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isSameDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return (
    x.getFullYear() === y.getFullYear() &&
    x.getMonth() === y.getMonth() &&
    x.getDate() === y.getDate()
  );
}

function whenLabel(ts: number): string {
  const now = Date.now();
  const mins = Math.floor(Math.max(0, now - ts) / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  if (isSameDay(ts, now)) return `${Math.floor(mins / 60)} h ago`;
  if (isSameDay(ts, now - 86400000)) return 'Yesterday';
  if (now - ts < 6 * 86400000) return DAY_NAMES[new Date(ts).getDay()];
  const d = new Date(ts);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

function previewOf(session: ChatSession): string {
  for (let i = session.messages.length - 1; i >= 0; i -= 1) {
    const m = session.messages[i];
    const text = (m.text || '')
      .replace(/[*_`#>]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) return text.length > 44 ? `${text.slice(0, 43)}…` : text;
  }
  return 'Cards and actions';
}

/** The last reply is still asking the user to approve something. */
function isWaiting(session: ChatSession): boolean {
  const last = session.messages[session.messages.length - 1];
  if (!last || last.role !== 'assistant' || !last.surfaceIds?.length) {
    return false;
  }
  return last.surfaceIds.some(id => {
    const surface = session.surfaces[id];
    if (!surface) return false;
    const json = JSON.stringify(surface);
    return json.includes('"confirm_') || json.includes('"approve_ui_step"');
  });
}

interface QuickLink {
  sheet: ActiveSheet;
  label: string;
  icon: LucideIcon;
  tint: TintName;
}

const QUICK_LINKS: QuickLink[] = [
  { sheet: 'plans', label: 'Plans', icon: Bell, tint: 'amber' },
  { sheet: 'activity', label: 'Activity', icon: History, tint: 'green' },
  { sheet: 'voice', label: 'Voice', icon: Mic, tint: 'violet' },
  { sheet: 'shortcuts', label: 'Shortcuts', icon: Zap, tint: 'blue' },
  { sheet: 'devices', label: 'Devices', icon: Smartphone, tint: 'cyan' },
];

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  visible,
  mode = 'drawer',
  topInset,
  bottomInset,
  sessions,
  activeSessionId,
  preferences,
  loadedModelName,
  modelLoading,
  permissionsReadyCount,
  permissionsTotalCount,
  plansLeftToday = 0,
  onClose,
  onSelectSession,
  onTogglePinSession,
  onRenameSession,
  onDeleteSession,
  onShareSession,
  onNewChat,
  onOpenPersonalize,
  onOpenModels,
  onOpenAccess,
  onOpenSheet,
}) => {
  const [rendered, setRendered] = useState(visible);
  const [search, setSearch] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const slideX = useRef(new Animated.Value(visible ? 0 : -340)).current;
  const scrimOpacity = useRef(new Animated.Value(visible ? 1 : 0)).current;

  useEffect(() => {
    if (visible) {
      setRendered(true);
      Animated.parallel([
        Animated.spring(slideX, {
          toValue: 0,
          damping: 24,
          stiffness: 260,
          mass: 0.85,
          useNativeDriver: true,
        }),
        Animated.timing(scrimOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else if (rendered) {
      setEditingId(null);
      setMenuId(null);
      Animated.parallel([
        Animated.timing(slideX, {
          toValue: -340,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(scrimOpacity, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setRendered(false);
        }
      });
    }
  }, [rendered, scrimOpacity, slideX, visible]);

  // Unsent empty chats stay out of history.
  const nonEmpty = useMemo(
    () =>
      sessions
        .filter(s => s.messages.length > 0)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [sessions],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return nonEmpty;
    return nonEmpty.filter(
      s =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some(m => m.text?.toLowerCase().includes(q)),
    );
  }, [nonEmpty, search]);

  const now = Date.now();
  const pinned = filtered.filter(s => s.pinned);
  const today = filtered.filter(s => !s.pinned && isSameDay(s.updatedAt, now));
  const previous = filtered.filter(
    s => !s.pinned && !isSameDay(s.updatedAt, now),
  );

  const initial = (preferences.displayName.trim()[0] ?? 'D').toUpperCase();
  const accessComplete =
    permissionsTotalCount > 0 && permissionsReadyCount >= permissionsTotalCount;

  const commitRename = () => {
    if (editingId && draftTitle.trim()) {
      onRenameSession(editingId, draftTitle.trim());
    }
    setEditingId(null);
  };

  const go = (fn: () => void) => {
    if (mode !== 'sidebar') onClose();
    fn();
  };

  const renderRow = (session: ChatSession) => {
    const isActive = session.id === activeSessionId;
    const waiting = isWaiting(session);

    if (editingId === session.id) {
      return (
        <View key={session.id} style={[styles.row, styles.rowEditing]}>
          <TextInput
            style={styles.renameInput}
            value={draftTitle}
            onChangeText={setDraftTitle}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={commitRename}
            selectionColor={colors.accentBright}
            cursorColor={colors.accentBright}
          />
          <TouchableOpacity
            accessibilityLabel="Save chat name"
            style={styles.rowIconBtn}
            onPress={commitRename}>
            <Check size={18} color={colors.accentBright} />
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View key={session.id}>
        <TouchableOpacity
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityState={{ selected: isActive }}
          accessibilityHint="Long-press for pin, rename, share and delete"
          accessibilityActions={[
            { name: 'pin', label: session.pinned ? 'Unpin' : 'Pin' },
            { name: 'rename', label: 'Rename' },
            ...(onShareSession ? [{ name: 'share', label: 'Share' }] : []),
            { name: 'delete', label: 'Delete' },
          ]}
          onAccessibilityAction={e => {
            if (e.nativeEvent.actionName === 'pin') onTogglePinSession(session.id);
            if (e.nativeEvent.actionName === 'rename') {
              setEditingId(session.id);
              setDraftTitle(session.title);
            }
            if (e.nativeEvent.actionName === 'share') onShareSession?.(session.id);
            if (e.nativeEvent.actionName === 'delete') onDeleteSession(session.id);
          }}
          style={[styles.row, isActive && styles.rowActive]}
          onLongPress={() => setMenuId(menuId === session.id ? null : session.id)}
          onPress={() => {
            setMenuId(null);
            onSelectSession(session.id);
            if (mode !== 'sidebar') onClose();
          }}>
          <View style={styles.rowText}>
            <Text
              style={[styles.rowTitle, isActive && styles.rowTitleActive]}
              numberOfLines={1}>
              {session.title}
            </Text>
            <Text
              style={[styles.rowSub, isActive && styles.rowSubActive]}
              numberOfLines={1}>
              {previewOf(session)} · {whenLabel(session.updatedAt)}
            </Text>
          </View>
          {waiting ? (
            <View
              style={styles.waitDot}
              accessibilityLabel="Waiting for you"
            />
          ) : null}
        </TouchableOpacity>
        {menuId === session.id ? (
          <View style={styles.menu}>
            <TouchableOpacity
              style={styles.menuBtn}
              onPress={() => {
                onTogglePinSession(session.id);
                setMenuId(null);
              }}>
              {session.pinned ? (
                <PinOff size={15} color={colors.textPrimary} />
              ) : (
                <Pin size={15} color={colors.textPrimary} />
              )}
              <Text style={styles.menuText}>{session.pinned ? 'Unpin' : 'Pin'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.menuBtn}
              onPress={() => {
                setMenuId(null);
                setEditingId(session.id);
                setDraftTitle(session.title);
              }}>
              <Pencil size={15} color={colors.textPrimary} />
              <Text style={styles.menuText}>Rename</Text>
            </TouchableOpacity>
            {onShareSession && session.messages.length > 0 ? (
              <TouchableOpacity
                style={styles.menuBtn}
                onPress={() => {
                  setMenuId(null);
                  onShareSession(session.id);
                }}>
                <Share2 size={15} color={colors.textPrimary} />
                <Text style={styles.menuText}>Share</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[styles.menuBtn, styles.menuDanger]}
              onPress={() => {
                setMenuId(null);
                onDeleteSession(session.id);
              }}>
              <Trash2 size={15} color={colors.statusDanger} />
              <Text style={[styles.menuText, { color: colors.statusDanger }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  };

  const renderGroup = (label: string, items: ChatSession[], icon?: boolean) => {
    if (!items.length) return null;
    return (
      <View style={styles.group}>
        <View style={styles.groupLabelRow}>
          {icon ? <Pin size={11} color={colors.textMuted} /> : null}
          <Text style={styles.groupLabel}>{label}</Text>
        </View>
        {items.map(renderRow)}
      </View>
    );
  };

  if (mode !== 'sidebar' && !rendered) {
    return null;
  }

  const innerContent = (
    <>
          <View style={styles.brandRow}>
            <BreathingMark size={32} animated={false} />
            <View style={styles.flex}>
              <Text style={styles.brandTitle}>Dex</Text>
              <Text style={styles.brandSub} numberOfLines={1}>
                Private · runs on your phone
              </Text>
            </View>
            <TouchableOpacity
              accessibilityLabel="New chat"
              activeOpacity={0.85}
              style={styles.newChatBtn}
              onPress={() => go(onNewChat)}>
              <SquarePen size={18} color={colors.onAccent} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchBox}>
            <Search size={16} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search chats"
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
              accessibilityLabel="Search chats"
            />
            {search ? (
              <TouchableOpacity
                accessibilityLabel="Clear search"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                onPress={() => setSearch('')}>
                <X size={15} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.history}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {filtered.length === 0 ? (
              <View style={styles.empty}>
                <MessageSquare size={22} color={colors.textDim} />
                <Text style={styles.emptyText}>
                  {search
                    ? 'No chats match that.'
                    : 'Your chats will show up here.'}
                </Text>
              </View>
            ) : (
              <>
                {renderGroup('PINNED', pinned, true)}
                {renderGroup('TODAY', today)}
                {renderGroup('PREVIOUS', previous)}
              </>
            )}
          </ScrollView>

          <View style={styles.quickRow}>
            {QUICK_LINKS.map(link => {
              const Icon = link.icon;
              const badge = link.sheet === 'plans' && plansLeftToday > 0 ? plansLeftToday : 0;
              return (
                <TouchableOpacity
                  key={link.sheet}
                  accessibilityRole="button"
                  accessibilityLabel={
                    badge ? `${link.label}, ${badge} left today` : link.label
                  }
                  activeOpacity={0.78}
                  style={styles.quickTile}
                  onPress={() => go(() => onOpenSheet?.(link.sheet))}>
                  <View style={[styles.quickIcon, { backgroundColor: tints[link.tint].bg }]}>
                    <Icon size={17} color={tints[link.tint].fg} />
                  </View>
                  <Text style={styles.quickLabel} numberOfLines={1}>
                    {link.label}
                  </Text>
                  {badge ? (
                    <View style={styles.quickBadge}>
                      <Text style={styles.quickBadgeText}>{badge}</Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.footer}>
            <TouchableOpacity
              activeOpacity={0.75}
              style={styles.footerRow}
              onPress={() => go(onOpenPersonalize)}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initial}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={styles.footerTitle} numberOfLines={1}>
                  {preferences.displayName || 'Personalize'}
                </Text>
                <Text style={styles.footerSub} numberOfLines={1}>
                  {STYLE_LABELS[preferences.responseStyle]} style ·{' '}
                  {preferences.memories.length}{' '}
                  {preferences.memories.length === 1 ? 'memory' : 'memories'}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
            <View style={styles.footerDivider} />
            <TouchableOpacity
              activeOpacity={0.75}
              style={styles.footerRow}
              onPress={() => go(onOpenModels)}>
              <View style={[styles.footerIcon, { backgroundColor: tints.blue.bg }]}>
                <Cpu size={17} color={tints.blue.fg} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.footerTitle}>AI models</Text>
                <Text
                  style={[styles.footerSub, loadedModelName ? styles.subGood : null]}
                  numberOfLines={1}>
                  {modelLoading
                    ? `Loading ${modelLoading.name}…`
                    : loadedModelName
                    ? `${loadedModelName} · running`
                    : 'Basic mode · tap to load one'}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
            <View style={styles.footerDivider} />
            <TouchableOpacity
              activeOpacity={0.75}
              style={styles.footerRow}
              onPress={() => go(onOpenAccess)}>
              <View
                style={[
                  styles.footerIcon,
                  { backgroundColor: accessComplete ? tints.green.bg : tints.amber.bg },
                ]}>
                <ShieldCheck
                  size={17}
                  color={accessComplete ? tints.green.fg : tints.amber.fg}
                />
              </View>
              <View style={styles.flex}>
                <Text style={styles.footerTitle}>Phone access & safety</Text>
                <Text
                  style={[
                    styles.footerSub,
                    accessComplete ? styles.subGood : styles.subWarn,
                  ]}
                  numberOfLines={1}>
                  {accessComplete
                    ? `All ${permissionsTotalCount} turned on`
                    : `${permissionsReadyCount} of ${permissionsTotalCount} turned on`}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
    </>
  );

  if (mode === 'sidebar') {
    return (
      <View
        accessibilityLabel="Chat history sidebar"
        style={[
          styles.sidebar,
          {
            paddingTop: Math.max(topInset, 12) + 8,
            paddingBottom: Math.max(bottomInset, 12) + 4,
          },
        ]}>
        {innerContent}
      </View>
    );
  }

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Animated.View style={[styles.scrim, { opacity: scrimOpacity }]}>
          <Pressable
            accessibilityLabel="Close menu"
            style={styles.flex}
            onPress={onClose}
          />
        </Animated.View>

        <Animated.View
          accessibilityLabel="Chat history"
          style={[
            styles.drawer,
            {
              paddingTop: Math.max(topInset, 12) + 8,
              paddingBottom: Math.max(bottomInset, 12) + 4,
              transform: [{ translateX: slideX }],
            },
          ]}>
          {innerContent}
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.backdrop,
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '84%',
    maxWidth: 336,
    gap: 14,
    paddingHorizontal: 14,
    backgroundColor: colors.bgElevated,
    borderTopRightRadius: 28,
    borderBottomRightRadius: 28,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    boxShadow: '16px 0px 40px rgba(0, 0, 0, 0.45)',
  },
  sidebar: {
    width: 300,
    height: '100%',
    gap: 14,
    paddingHorizontal: 14,
    backgroundColor: colors.bgElevated,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  brandRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.textPrimary,
  },
  brandSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  newChatBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  searchBox: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 15,
    color: colors.textPrimary,
  },
  history: {
    gap: 12,
    paddingBottom: 4,
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 40,
    paddingHorizontal: 16,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
  },
  group: {
    gap: 4,
  },
  groupLabelRow: {
    height: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    marginBottom: 2,
  },
  groupLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  row: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  rowActive: {
    borderColor: 'rgba(45, 212, 191, 0.30)',
    backgroundColor: 'rgba(45, 212, 191, 0.10)',
  },
  rowEditing: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.surface,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  rowTitleActive: {
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.textMuted,
  },
  rowSubActive: {
    color: colors.textSecondary,
  },
  waitDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FBBF24',
  },
  rowIconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  renameInput: {
    flex: 1,
    paddingVertical: 4,
    fontSize: 14,
    color: colors.textPrimary,
  },
  menu: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 6,
  },
  menuBtn: {
    flex: 1,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  menuDanger: {
    borderColor: colors.statusDangerBorder,
    backgroundColor: colors.statusDangerSoft,
  },
  menuText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 6,
  },
  quickTile: {
    flex: 1,
    minWidth: 0,
    height: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  quickIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  quickBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FBBF24',
  },
  quickBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#271A02',
  },
  footer: {
    padding: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  footerRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  footerDivider: {
    height: 1,
    marginLeft: 56,
    marginRight: 10,
    backgroundColor: colors.borderSubtle,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.onAccent,
  },
  footerIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  footerSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  subGood: {
    color: tints.green.fg,
  },
  subWarn: {
    color: colors.statusWarn,
  },
});
