// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { collapseGroups, fitTabs } from '@/app/components/ribbon/ribbon-layout';

describe('PDF ribbon layout', () => {
  it('PDF ribbon layout keeps the current tab and moves the rest into the overflow menu', () => {
    const widths = [60, 60, 60, 60, 60, 60, 60];
    expect(fitTabs(widths, 500, 30, 0)).toEqual({ visible: [0, 1, 2, 3, 4, 5, 6], hidden: [] });
    // 390 px window: room for 4 tabs beside "…"
    expect(fitTabs(widths, 280, 30, 1)).toEqual({ visible: [0, 1, 2, 3], hidden: [4, 5, 6] });
    // the current tab replaces the last visible one
    expect(fitTabs(widths, 280, 30, 6)).toEqual({ visible: [0, 1, 2, 6], hidden: [3, 4, 5] });
    // a wide current tab pushes out as many as it needs
    expect(fitTabs([60, 60, 60, 60, 150], 300, 30, 4)).toEqual({
      visible: [0, 1, 4],
      hidden: [2, 3],
    });
    // no room at all: still the current tab
    expect(fitTabs(widths, 40, 30, 3)).toEqual({ visible: [3], hidden: [0, 1, 2, 4, 5, 6] });
  });

  it('PDF ribbon layout collapses groups from the end until they fit', () => {
    expect(collapseGroups([200, 150, 300], 64, 700)).toEqual([false, false, false]);
    expect(collapseGroups([200, 150, 300], 64, 500)).toEqual([false, false, true]);
    expect(collapseGroups([200, 150, 300], 64, 380)).toEqual([false, true, true]);
    // a group already as narrow as its menu button stays
    expect(collapseGroups([200, 60, 300], 64, 300)).toEqual([true, false, true]);
    // nothing fits: everything collapses, the panel scrolls sideways
    expect(collapseGroups([200, 150, 300], 64, 100)).toEqual([true, true, true]);
  });
});
