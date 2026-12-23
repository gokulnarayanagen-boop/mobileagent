import { NativeModules, Platform } from 'react-native';

const native = Platform.OS === 'android' ? NativeModules.Files : undefined;

export interface PickedFile {
  kind: 'image' | 'pdf' | 'text';
  path: string;
  name: string;
  width?: number;
  height?: number;
  bytes?: number;
}

/** A voice note shared from another app. */
export interface SharedAudio {
  kind: 'audio';
  path: string;
  name: string;
  bytes?: number;
}

function need() {
  if (!native) throw new Error('Files are only available on the phone');
  return native;
}

/** True when the user backed out of a picker (not an error to show). */
export function isCancel(e: unknown): boolean {
  return (e as { code?: string })?.code === 'CANCELLED';
}

export const Files = {
  isAvailable: () => Boolean(native),

  saveTextDocument(fileName: string, mime: string, text: string): Promise<{ name: string }> {
    return need().saveTextDocument(fileName, mime, text);
  },
  openTextDocument(mimes: string[]): Promise<{ name: string; text: string }> {
    return need().openTextDocument(mimes);
  },

  pickImage(): Promise<PickedFile> {
    return need().pickImage();
  },
  takePhoto(): Promise<PickedFile> {
    return need().takePhoto();
  },
  pickDocument(): Promise<PickedFile> {
    return need().pickDocument();
  },

  recognizeText(path: string): Promise<{ text: string }> {
    return need().recognizeText(path);
  },
  /** Line by line as they stand on the paper, names beside their amounts. */
  readRows(path: string): Promise<string> {
    return need().readRows(path);
  },
  pdfToText(path: string, maxPages = 12): Promise<{ text: string; pages: number; totalPages: number }> {
    return need().pdfToText(path, maxPages);
  },
  readTextFile(path: string, maxChars = 60000): Promise<string> {
    return need().readTextFile(path, maxChars);
  },
  deleteAttachment(path: string): Promise<boolean> {
    return native ? native.deleteAttachment(path) : Promise.resolve(false);
  },
};
