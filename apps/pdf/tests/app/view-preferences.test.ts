// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import {
  clampSidebarWidth,
  loadViewPreferences,
  saveViewPreferences,
  VIEW_PREFERENCES_KEY,
} from '@/app/preferences/view-preferences';

afterEach(() => localStorage.clear());

it('PDF sidebar preferences clamp narrow viewports and tolerate invalid or blocked storage', () => {
  expect(clampSidebarWidth(500, 1000)).toBe(320);
  expect(clampSidebarWidth(20, 1000)).toBe(120);
  expect(clampSidebarWidth(500, 250)).toBe(100);
  expect(clampSidebarWidth(Number.NaN, 1000)).toBe(168);
  localStorage.setItem(VIEW_PREFERENCES_KEY, 'not JSON');
  expect(loadViewPreferences().sidebarWidth).toBe(168);
  saveViewPreferences({ sidebarWidth: 280 });
  expect(loadViewPreferences().sidebarWidth).toBe(280);
  const blocked = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('full');
    },
  };
  expect(() => saveViewPreferences({ sidebarWidth: 240 }, blocked)).not.toThrow();
  expect(loadViewPreferences(blocked).sidebarWidth).toBe(168);
});
