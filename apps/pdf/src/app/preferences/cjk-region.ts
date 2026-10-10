// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n';
import { setCjkRegion, type CjkRegion } from '@/engine/text/config';

export type CjkPreference = 'auto' | CjkRegion;
export const CJK_PREFERENCE_KEY = 'gladoffice-pdf-cjk-region';
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

function valid(value: unknown): value is CjkPreference {
  return value === 'auto' || value === 'SC' || value === 'TC' || value === 'JP';
}

function browserStorage(): PreferenceStorage | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

/** Preserve the editor's existing automatic UI/browser language resolution. */
function automaticRegion(lang: Lang, browserLanguage: string): CjkRegion {
  if (lang === 'zh') return 'SC';
  if (lang === 'zh-TW') return 'TC';
  if (lang === 'ja') return 'JP';
  return /^ja/i.test(browserLanguage)
    ? 'JP'
    : /^zh-(TW|HK|MO|Hant)/i.test(browserLanguage)
      ? 'TC'
      : 'SC';
}

export interface CjkPreferences {
  getSnapshot(): CjkPreference;
  subscribe(listener: () => void): () => void;
  set(preference: CjkPreference): boolean;
  setLanguage(lang: Lang): void;
  dispose(): void;
}

/** A chrome preference; it never edits a PDF or adds document history. */
export function createCjkPreferences(
  initialLanguage: Lang,
  options: { storage?: PreferenceStorage | null; browserLanguage?: string } = {},
): CjkPreferences {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const browserLanguage = options.browserLanguage ?? globalThis.navigator?.language ?? 'en';
  let preference: CjkPreference = 'auto';
  let lang = initialLanguage;
  let disposed = false;
  const listeners = new Set<() => void>();
  try {
    const stored = storage?.getItem(CJK_PREFERENCE_KEY);
    if (valid(stored)) preference = stored;
  } catch {
    // Storage can be disabled while the editor remains usable.
  }
  const apply = () =>
    setCjkRegion(preference === 'auto' ? automaticRegion(lang, browserLanguage) : preference);
  apply();
  return {
    getSnapshot: () => preference,
    subscribe(listener) {
      if (!disposed) listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      if (disposed || !valid(next)) return false;
      preference = next;
      try {
        storage?.setItem(CJK_PREFERENCE_KEY, next);
      } catch {
        // Keep the session preference when persistence is unavailable.
      }
      apply();
      listeners.forEach((listener) => listener());
      return true;
    },
    setLanguage(next) {
      if (disposed) return;
      lang = next;
      apply();
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}

const unavailable: CjkPreferences = {
  getSnapshot: () => 'auto',
  subscribe: () => () => {},
  set: () => false,
  setLanguage() {},
  dispose() {},
};
let current: CjkPreferences | null = null;

export function getCjkPreferences(): CjkPreferences {
  return current ?? unavailable;
}

/** Each editor frame owns one preference controller for its whole lifetime. */
export function installCjkPreferences(preferences: CjkPreferences): () => void {
  current = preferences;
  return () => {
    if (current === preferences) current = null;
    preferences.dispose();
  };
}
