// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { clampZoom, nextZoomStep, viewStore } from '@/app/stores/viewStore';

describe('viewStore', () => {
  it('steps zoom through the preset list and clamps', () => {
    const s = viewStore.getState();
    s.setZoom(1);
    s.zoomIn();
    expect(viewStore.getState().zoom).toBe(1.25);
    s.setZoom(0.25);
    s.zoomOut();
    expect(viewStore.getState().zoom).toBe(0.25);
    s.setZoom(20);
    expect(viewStore.getState().zoom).toBe(8);
    expect(viewStore.getState().zoomMode).toBe('custom');
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(nextZoomStep(1.1, 1)).toBe(1.25);
    expect(nextZoomStep(1.1, -1)).toBe(1);
  });

  it('toggles the left panel', () => {
    const s = viewStore.getState();
    s.setLeftPanel('pages');
    s.toggleLeftPanel('pages');
    expect(viewStore.getState().leftPanel).toBeNull();
    s.toggleLeftPanel('bookmarks');
    expect(viewStore.getState().leftPanel).toBe('bookmarks');
  });

  it('switches tools and tabs', () => {
    const s = viewStore.getState();
    s.setTool('select');
    s.setTab('review');
    expect(viewStore.getState()).toMatchObject({ tool: 'select', tab: 'review' });
    s.goToPage(3);
    expect(viewStore.getState().currentPage).toBe(3);
    expect(viewStore.getState().scrollTarget?.page).toBe(3);
  });
});
