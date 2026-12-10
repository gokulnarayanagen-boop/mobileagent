import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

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
  calendar?: boolean;
  exactAlarms?: boolean;
  defaultAssistant?: boolean;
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
  brightnessPct: number;
  dndEnabled: boolean;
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
}

export interface CapturedNotificationInfo {
  key: string;
  packageName: string;
  appName: string;
  title: string;
  text: string;
  timestamp: number;
  canReply: boolean;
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

  async openSystemSetting(
    target:
      | 'notification_listener'
      | 'accessibility'
      | 'overlay'
      | 'write_settings'
      | 'default_assistant'
      | 'exact_alarms'
      | 'voice_input'
      | 'speech_languages'
      | 'app_details',
  ): Promise<boolean> {
    return requireNative().openSystemSetting(target);
  },

  async getDeviceStatus(): Promise<NativeDeviceStatus> {
    return requireNative().getDeviceStatus();
  },

  async setFlashlight(enabled: boolean): Promise<boolean> {
    return requireNative().setFlashlight(enabled);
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

  async openUrl(url: string): Promise<string> {
    return requireNative().openUrl(url);
  },

  async setAlarm(hour: number, minute: number, label = ''): Promise<boolean> {
    return requireNative().setAlarm(hour, minute, label);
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
};
