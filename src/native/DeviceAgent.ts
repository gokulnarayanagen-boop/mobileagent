import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import type { FoundPhotos, PhotoQuery } from '../files/photos';
import type { FileQuery, PhoneFile } from '../files/searchFiles';
import { Files, isCancel, type PickedFile } from './Files';
import { PhoneFiles } from './PhoneFiles';

export interface NativePermissionStatus {
  smsRead: boolean;
  smsSend: boolean;
  contacts: boolean;
  callPhone: boolean;
  recordAudio: boolean;
  postNotifications: boolean;
  notificationListener: boolean;
  accessibility: boolean;
  overlay: boolean;
  writeSettings: boolean;
  dndAccess?: boolean;
  calendar?: boolean;
  exactAlarms?: boolean;
  defaultAssistant?: boolean;
  batteryUnrestricted?: boolean;
  hasIrBlaster?: boolean;
  /** All files access, to find a file by its name. */
  files?: boolean;
  /** Pictures, for the words in screenshots. */
  photos?: boolean;
  /** How often apps are opened. */
  usageAccess?: boolean;
}

export interface HotspotResult {
  enabled: boolean;
  toggled: boolean;
  opened: boolean;
  already?: boolean;
  method: 'quick_settings' | 'settings';
  needsAccessibility?: boolean;
}

export interface RingerModeResult {
  mode: 'normal' | 'vibrate' | 'silent';
  applied: boolean;
  needsDndAccess?: boolean;
}

export interface DndResult {
  enabled: boolean;
  applied: boolean;
  needsDndAccess?: boolean;
}

export interface AutoRotateResult {
  enabled: boolean;
  applied: boolean;
  needsWriteSettings?: boolean;
}

export interface MediaControlResult {
  action: string;
  ok: boolean;
}

export interface WifiPanelResult {
  opened: boolean;
  mode: 'panel' | 'settings';
}

export interface BluetoothResult {
  enabled: boolean;
  mode: 'prompt' | 'settings';
  toggled?: boolean;
  already?: boolean;
}

export interface DisableAccessibilityResult {
  disabled: boolean;
  wasEnabled: boolean;
}

export interface NowPlayingInfo {
  hasSession: boolean;
  playing: boolean;
  needsNotificationAccess?: boolean;
  title?: string;
  artist?: string;
  album?: string;
  packageName?: string;
  appName?: string;
  positionMs?: number;
  durationMs?: number;
}

export interface NavigateResult {
  opened: boolean;
  destination: string;
  mode: string;
}

export interface MapsSearchResult {
  opened: boolean;
  query: string;
}

export interface PlayMediaQueryResult {
  opened: boolean;
  query: string;
  app: string;
}

export interface ComposeEmailResult {
  opened: boolean;
  to: string;
  subject: string;
}

export interface TelegramOpenResult {
  opened: boolean;
  target: string;
  app: string;
}

export interface InsertContactResult {
  opened: boolean;
  name: string;
  phone: string;
}

export interface ClockOpenResult {
  opened: boolean;
  target: string;
}

export interface DismissNotificationsResult {
  dismissed: number;
}

export type SystemSettingTarget =
  | 'notification_listener'
  | 'accessibility'
  | 'usage_access'
  | 'overlay'
  | 'write_settings'
  | 'dnd_access'
  | 'default_assistant'
  | 'exact_alarms'
  | 'voice_input'
  | 'speech_languages'
  | 'hotspot'
  | 'wifi'
  | 'mobile_data'
  | 'bluetooth'
  | 'airplane_mode'
  | 'battery_saver'
  | 'location'
  | 'display'
  | 'sound'
  | 'storage'
  | 'settings'
  | 'battery_optimization'
  | 'oem_autostart'
  | 'app_details';

export interface IrStatusResult {
  hasEmitter: boolean;
  minFreq?: number;
  maxFreq?: number;
  supportedTvBrands: string[];
  supportedAcBrands: string[];
}

export interface IrTransmitResult {
  ok: boolean;
  label: string;
  carrierHz: number;
  pulses: number;
}

export interface RingDeviceResult {
  ringing: boolean;
  durationSeconds: number;
}

export interface FetchedPage {
  url: string;
  title: string;
  description: string;
  text: string;
}

export interface NativeDeviceStatus {
  batteryPct: number;
  isCharging: boolean;
  wifiConnected: boolean;
  networkType: string;
  mediaVolumePct: number;
  ringVolumePct: number;
  alarmVolumePct?: number;
  notificationVolumePct?: number;
  brightnessPct: number;
  dndEnabled: boolean;
  ringerMode?: 'normal' | 'vibrate' | 'silent';
  autoRotate?: boolean;
  flashlightOn: boolean;
  totalRamBytes: number;
  availRamBytes: number;
  localTime: string;
}

export interface InstalledAppInfo {
  label: string;
  packageName: string;
}

export interface ContactMatch {
  name: string;
  phoneNumber: string;
}

export interface SmsMessageInfo {
  id: string;
  address: string;
  contactName: string;
  body: string;
  timestamp: number;
  isInbox: boolean;
  isRead?: boolean;
}

export interface CapturedNotificationInfo {
  key: string;
  packageName: string;
  appName: string;
  title: string;
  text: string;
  timestamp: number;
  canReply: boolean;
  /** Known to be a group chat. */
  isGroup?: boolean;
  /** Messages since the user last wrote. */
  count?: number;
}

export interface ScreenTextInfo {
  packageName: string;
  appName: string;
  text: string;
  timestamp?: number;
}

export interface UiElementInfo {
  index: number;
  className: string;
  label: string;
  centerX: number;
  centerY: number;
  clickable: boolean;
  editable: boolean;
  scrollable: boolean;
}

export interface VoiceRecognitionEvent {
  type: 'partial' | 'final' | 'error';
  text: string;
  error: string;
}

const native =
  Platform.OS === 'android' ? NativeModules.DeviceAgent : undefined;

const emitter = native ? new NativeEventEmitter(native) : null;

function requireNative() {
  if (!native) {
    throw new Error('DeviceAgent native module is only available on Android.');
  }
  return native;
}

export const DeviceAgent = {
  isAvailable(): boolean {
    return Boolean(native);
  },

  async getPermissionStatus(): Promise<NativePermissionStatus> {
    if (!native) {
      return {
        smsRead: false,
        smsSend: false,
        contacts: false,
        callPhone: false,
        recordAudio: false,
        postNotifications: false,
        notificationListener: false,
        accessibility: false,
        overlay: false,
        writeSettings: false,
      };
    }
    return native.getPermissionStatus();
  },

  async requestRuntimePermissions(
    keys?: string[],
  ): Promise<NativePermissionStatus> {
    if (!native) {
      return DeviceAgent.getPermissionStatus();
    }
    return native.requestRuntimePermissions(keys ?? []);
  },

  async openSystemSetting(target: SystemSettingTarget): Promise<boolean> {
    return requireNative().openSystemSetting(target);
  },

  /** Whether the user lets Dex look for files on the phone. */
  async filesAllowed(): Promise<boolean> {
    return PhoneFiles.allowed();
  },

  async findPhotos(q: PhotoQuery): Promise<FoundPhotos> {
    return PhoneFiles.photos(q);
  },

  async sendFiles(paths: string[], to: { app: string; number: string; email: string }): Promise<{ app: string }> {
    return PhoneFiles.sendTo(paths, to);
  },

  /** A photo or PDF of a bill or card, line by line. */
  async readRows(path: string): Promise<string> {
    return Files.readRows(path);
  },

  /** A photo of a bill or card, read line by line and not kept; null when the user backed out. */
  async scanPaper(from: 'camera' | 'gallery' = 'camera'): Promise<string | null> {
    let photo: PickedFile;
    try {
      photo = await (from === 'camera' ? Files.takePhoto() : Files.pickImage());
    } catch (e) {
      if (isCancel(e)) return null;
      throw e;
    }
    try {
      return await Files.readRows(photo.path);
    } finally {
      Files.deleteAttachment(photo.path).catch(() => undefined);
    }
  },

  async findFiles(q: FileQuery): Promise<PhoneFile[]> {
    return PhoneFiles.find(q);
  },

  async getDeviceStatus(): Promise<NativeDeviceStatus> {
    return requireNative().getDeviceStatus();
  },

  async setFlashlight(enabled: boolean): Promise<boolean> {
    return requireNative().setFlashlight(enabled);
  },

  async setHotspot(enabled: boolean): Promise<HotspotResult> {
    return requireNative().setHotspot(enabled);
  },

  async setRingerMode(
    mode: 'normal' | 'vibrate' | 'silent',
  ): Promise<RingerModeResult> {
    return requireNative().setRingerMode(mode);
  },

  async setDnd(enabled: boolean): Promise<DndResult> {
    return requireNative().setDnd(enabled);
  },

  async setAutoRotate(enabled: boolean): Promise<AutoRotateResult> {
    return requireNative().setAutoRotate(enabled);
  },

  async controlMedia(
    action: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'mute' | 'unmute',
  ): Promise<MediaControlResult> {
    return requireNative().controlMedia(action);
  },

  async openWifiPanel(): Promise<WifiPanelResult> {
    return requireNative().openWifiPanel();
  },

  async setBluetooth(enabled: boolean): Promise<BluetoothResult> {
    return requireNative().setBluetooth(enabled);
  },

  async disableAccessibility(): Promise<DisableAccessibilityResult> {
    return requireNative().disableAccessibility();
  },

  async setVolume(
    stream: 'media' | 'ring' | 'alarm' | 'notification',
    percent: number,
  ): Promise<number> {
    return requireNative().setVolume(stream, Math.round(percent));
  },

  async setBrightness(percent: number): Promise<number> {
    return requireNative().setBrightness(Math.round(percent));
  },

  async getClipboard(): Promise<string> {
    return requireNative().getClipboard();
  },

  async setClipboard(text: string): Promise<boolean> {
    if (!native) return false;
    return native.setClipboard(text);
  },

  async listInstalledApps(): Promise<InstalledAppInfo[]> {
    return requireNative().listInstalledApps();
  },

  async openApp(query: string): Promise<InstalledAppInfo> {
    return requireNative().openApp(query);
  },

  async openUrlInApp(url: string, packageName: string): Promise<boolean> {
    return requireNative().openUrlInApp(url, packageName);
  },

  /** Opens these words in the Google app, or in the browser when it isn't there. */
  async googleIt(words: string): Promise<boolean> {
    return requireNative().googleIt(words);
  },

  async openUrl(url: string): Promise<string> {
    return requireNative().openUrl(url);
  },

  /** `days`: repeats on those days, 1 Sunday … 7 Saturday. */
  async setAlarm(hour: number, minute: number, label = '', days: number[] = []): Promise<boolean> {
    return requireNative().setAlarm(hour, minute, label, days);
  },

  async setTimer(seconds: number, label = ''): Promise<boolean> {
    return requireNative().setTimer(Math.round(seconds), label);
  },

  async makeCall(
    phoneNumber: string,
  ): Promise<{ mode: 'call' | 'dialer'; phoneNumber: string }> {
    return requireNative().makeCall(phoneNumber);
  },

  /**
   * The phone's contact picker: the contact the user taps, or null if they
   * close it. Needs no Contacts permission.
   */
  async pickContact(): Promise<ContactMatch | null> {
    const picker = NativeModules.ContactPicker;
    if (!picker?.pickPhoneNumber) return null;
    const r = await picker.pickPhoneNumber();
    return r && r.phoneNumber ? { name: String(r.name ?? ''), phoneNumber: String(r.phoneNumber) } : null;
  },

    /**
   * Opens WhatsApp on that chat with the message typed in. With "Screen reader
   * & taps" on, Dex presses Send itself (sent: true); otherwise the user does.
   */
  async openWhatsAppChat(
    phoneNumber: string,
    message: string,
    autoSend = true,
  ): Promise<{ opened: boolean; sent?: boolean; phoneNumber: string; app: string }> {
    return requireNative().openWhatsAppChat(phoneNumber, message, autoSend);
  },

  async searchContacts(query: string, limit = 10): Promise<ContactMatch[]> {
    return requireNative().searchContacts(query, limit);
  },

  async readSms(
    limit = 15,
    senderQuery?: string,
  ): Promise<SmsMessageInfo[]> {
    return requireNative().readSms(limit, senderQuery ?? null);
  },

  async readSmsSince(
    sinceMs: number,
    maxCount = 400,
  ): Promise<SmsMessageInfo[]> {
    return requireNative().readSmsSince(sinceMs, maxCount);
  },

  /** When Dex was installed. Nothing older is ever read. 0 when unknown. */
  async readingSince(): Promise<number> {
    return native?.readingSince ? native.readingSince() : 0;
  },

  async getNowPlaying(): Promise<NowPlayingInfo> {
    return requireNative().getNowPlaying();
  },

  async seekMedia(offsetSeconds: number): Promise<boolean> {
    return requireNative().seekMedia(Math.round(offsetSeconds));
  },

  async dismissNotifications(
    appFilter?: string,
  ): Promise<DismissNotificationsResult> {
    return requireNative().dismissNotifications(appFilter ?? null);
  },

  async navigateTo(
    destination: string,
    mode?: string,
  ): Promise<NavigateResult> {
    return requireNative().navigateTo(destination, mode ?? 'drive');
  },

  async searchMaps(query: string): Promise<MapsSearchResult> {
    return requireNative().searchMaps(query);
  },

  async playMediaQuery(
    query: string,
    app?: string,
  ): Promise<PlayMediaQueryResult> {
    return requireNative().playMediaQuery(query, app ?? '');
  },

  async composeEmail(
    to: string,
    subject = '',
    body = '',
  ): Promise<ComposeEmailResult> {
    return requireNative().composeEmail(to, subject, body);
  },

  async openTelegramChat(
    target: string,
    message = '',
  ): Promise<TelegramOpenResult> {
    return requireNative().openTelegramChat(target, message);
  },

  async insertContact(
    name: string,
    phone = '',
    email = '',
  ): Promise<InsertContactResult> {
    return requireNative().insertContact(name, phone, email);
  },

  async openClock(
    target: 'alarms' | 'timers' | 'dismiss' = 'alarms',
  ): Promise<ClockOpenResult> {
    return requireNative().openClock(target);
  },

  async sendSms(
    phoneNumber: string,
    message: string,
  ): Promise<{ sent: boolean; phoneNumber: string }> {
    return requireNative().sendSms(phoneNumber, message);
  },

  async getRecentNotifications(
    appFilter?: string,
    limit = 20,
  ): Promise<CapturedNotificationInfo[]> {
    return requireNative().getRecentNotifications(appFilter ?? null, limit);
  },

  async replyToNotification(key: string, message: string): Promise<boolean> {
    return requireNative().replyToNotification(key, message);
  },

  async readScreenText(): Promise<ScreenTextInfo> {
    return requireNative().readScreenText();
  },

  async getScreenElements(): Promise<{
    appName: string;
    elements: UiElementInfo[];
  }> {
    return requireNative().getScreenElements();
  },

  /** Works behind another app too, where setTimeout stops. */
  async pause(ms: number): Promise<void> {
    if (native?.pause) await native.pause(ms);
  },

  async performUiAction(
    action: string,
    elementIndex = 0,
    text?: string,
  ): Promise<{ success: boolean; message: string }> {
    return requireNative().performUiAction(action, elementIndex, text ?? null);
  },

  async fetchUrlText(url: string): Promise<FetchedPage> {
    return requireNative().fetchUrlText(url);
  },

  async speakText(text: string): Promise<boolean> {
    if (!native) return false;
    return native.speakText(text);
  },

  async stopSpeaking(): Promise<boolean> {
    if (!native) return false;
    return native.stopSpeaking();
  },

  async startSpeechRecognition(): Promise<boolean> {
    return requireNative().startSpeechRecognition();
  },

  async stopSpeechRecognition(): Promise<boolean> {
    if (!native) return false;
    return native.stopSpeechRecognition();
  },

  subscribeVoiceEvents(
    cb: (event: VoiceRecognitionEvent) => void,
  ): () => void {
    if (!emitter) return () => {};
    const sub = emitter.addListener('VoiceRecognitionEvent', cb);
    return () => sub.remove();
  },

  async hasIrBlaster(): Promise<IrStatusResult> {
    if (!native) {
      return {
        hasEmitter: false,
        supportedTvBrands: [],
        supportedAcBrands: [],
      };
    }
    return native.hasIrBlaster();
  },

  async sendIrCommand(
    deviceType: string,
    brand: string,
    action: string,
  ): Promise<IrTransmitResult> {
    return requireNative().sendIrCommand(deviceType, brand, action);
  },

  async sendRawIr(carrierHz: number, pattern: number[]): Promise<IrTransmitResult> {
    return requireNative().sendRawIr(carrierHz, pattern);
  },

  async ringDevice(durationSeconds = 8, stop = false): Promise<RingDeviceResult> {
    return requireNative().ringDevice(durationSeconds, stop);
  },
};
