import { AppState, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { FoundPhotos, PhotoQuery } from '../files/photos';
import type { FileQuery, PhoneFile } from '../files/searchFiles';
import type { PickedFile } from './Files';

const native = Platform.OS === 'android' ? NativeModules.PhoneFiles : undefined;

function need() {
  if (!native) throw new Error('Files are only available on the phone');
  return native;
}

/** Resolves when the user is back in Dex, or after a while. */
function backInDex(): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      sub.remove();
      clearTimeout(timer);
      resolve();
    };
    const sub = AppState.addEventListener('change', s => s === 'active' && done());
    const timer = setTimeout(done, 180_000);
  });
}

/** The files on the phone: found by name, and opened, shared or read only when the user taps one. */
export const PhoneFiles = {
  isAvailable: () => Boolean(native),

  allowed(): Promise<boolean> {
    return native ? native.allowed() : Promise.resolve(false);
  },

  /** Asks for access: Android's own page for it (or a question on older phones). True once it is on. */
  async askAccess(): Promise<boolean> {
    if (!native) return false;
    if (await native.allowed()) return true;
    if (Number(Platform.Version) < 30) {
      const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE);
      return r === PermissionsAndroid.RESULTS.GRANTED;
    }
    const on = await native.askAccess();
    if (on || AppState.currentState === 'active') return on;
    // Some phones answer at once, with the page still open.
    await backInDex();
    return native.allowed();
  },

  /** The same page, also when it is on: Android only lets people turn it off there. */
  async changeAccess(): Promise<void> {
    if (!(await PhoneFiles.allowed()) || Number(Platform.Version) < 30) await PhoneFiles.askAccess();
    else await need().askAccess();
  },

  find(q: FileQuery): Promise<PhoneFile[]> {
    return need().find(q);
  },
  /** By date and folder, from the phone's own list; no photo is opened for it. */
  photos(q: PhotoQuery): Promise<FoundPhotos> {
    return need().photos(q);
  },
  /** A small copy to show, at most `side` long, as an address for <Image>. */
  preview(path: string, side: number): Promise<string> {
    return native ? native.preview(path, Math.round(side)) : Promise.reject(new Error('Pictures are only on the phone'));
  },
  /** A web picture, fetched when the user shares it or asks about it. */
  fetchPicture(url: string): Promise<string> {
    return need().fetchPicture(url);
  },
  open(path: string): Promise<boolean> {
    return need().open(path);
  },
  share(path: string): Promise<boolean> {
    return need().share(path);
  },
  /** Opens the app with the files ready; the user taps Send there. */
  sendTo(paths: string[], to: { app: string; number: string; email: string }): Promise<{ app: string }> {
    return need().sendTo(paths, to);
  },
  /** A copy for a question about it. */
  attach(path: string): Promise<PickedFile> {
    return need().attach(path);
  },
};
