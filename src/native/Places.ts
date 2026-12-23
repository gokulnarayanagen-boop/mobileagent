import { NativeModules, Platform } from 'react-native';
import { DeviceAgent } from './DeviceAgent';

const native = Platform.OS === 'android' ? NativeModules.Places : undefined;

export interface LocationStatus {
  /** While Dex is open. */
  here: boolean;
  /** Also while it is closed: needed to notice leaving or reaching a place. */
  always: boolean;
  /** Location is switched on in the phone, with the part that notices places while the screen is off. */
  on: boolean;
}

export const PlacesNative = {
  isAvailable: () => Boolean(native),
  async status(): Promise<LocationStatus> {
    return native ? native.status() : { here: false, always: false, on: false };
  },
  /** Where the phone is now; rejects when it may not say or cannot tell. */
  here(): Promise<{ lat: number; lng: number; accuracy: number }> {
    if (!native) return Promise.reject(new Error('Places work on the phone only'));
    return native.here();
  },
  /** The reminders kept on the Android side, as JSON. */
  async list(): Promise<string> {
    return native ? native.list() : '[]';
  },
  /** Resolves with why the places can't be watched ("no_access"), or null. */
  async save(json: string): Promise<string | null> {
    return native ? native.save(json) : null;
  },
  async watch(): Promise<string | null> {
    return native ? native.watch() : null;
  },
  /** Android's own question to turn location on; false when it stayed off. */
  async turnOn(): Promise<boolean> {
    return native ? native.turnOn() : false;
  },
  /** Android asks: first while in use, then "Allow all the time". */
  async allow(always: boolean): Promise<LocationStatus> {
    await DeviceAgent.requestRuntimePermissions(['location']).catch(() => null);
    const now = await PlacesNative.status();
    if (!always || !now.here || now.always) return now;
    await DeviceAgent.requestRuntimePermissions(['location_always']).catch(() => null);
    return PlacesNative.status();
  },
};
