// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import { createCjkPreferences, CJK_PREFERENCE_KEY } from '@/app/preferences/cjk-region';
import { getCjkRegion, setCjkRegion } from '@/engine/text/config';

afterEach(() => {
  localStorage.clear();
  setCjkRegion('SC');
});

it('PDF explicit CJK preference survives language changes and reinitialization', () => {
  const preferences = createCjkPreferences('en', { storage: localStorage, browserLanguage: 'en' });
  expect(preferences.set('JP')).toBe(true);
  preferences.setLanguage('zh-TW');
  expect(preferences.getSnapshot()).toBe('JP');
  expect(getCjkRegion()).toBe('JP');
  preferences.dispose();
  const reopened = createCjkPreferences('zh', { storage: localStorage, browserLanguage: 'zh' });
  expect(reopened.getSnapshot()).toBe('JP');
  expect(getCjkRegion()).toBe('JP');
  reopened.dispose();
  expect(reopened.set('SC')).toBe(false);
});

it('PDF automatic CJK preference follows UI and browser language', () => {
  const preferences = createCjkPreferences('en', { storage: null, browserLanguage: 'zh-Hant-HK' });
  expect(getCjkRegion()).toBe('TC');
  preferences.setLanguage('ja');
  expect(getCjkRegion()).toBe('JP');
  preferences.set('SC');
  preferences.setLanguage('ja');
  expect(getCjkRegion()).toBe('SC');
  preferences.set('auto');
  expect(getCjkRegion()).toBe('JP');
  preferences.setLanguage('zh');
  expect(getCjkRegion()).toBe('SC');
  preferences.dispose();
});

it('PDF CJK preference tolerates invalid and unavailable storage', () => {
  localStorage.setItem(CJK_PREFERENCE_KEY, 'invalid');
  const invalid = createCjkPreferences('ja', { storage: localStorage });
  expect(invalid.getSnapshot()).toBe('auto');
  expect(getCjkRegion()).toBe('JP');
  invalid.dispose();
  const blocked = {
    getItem: () => {
      throw new Error('Blocked');
    },
    setItem: () => {
      throw new Error('Quota exceeded');
    },
  };
  const preferences = createCjkPreferences('en', { storage: blocked, browserLanguage: 'en' });
  preferences.set('TC');
  preferences.setLanguage('ja');
  expect(preferences.getSnapshot()).toBe('TC');
  expect(getCjkRegion()).toBe('TC');
  preferences.dispose();
});
