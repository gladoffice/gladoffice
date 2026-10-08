import { describe, expect, it } from 'vitest';
import { clampZoom, nextZoomStep, useViewStore } from '@/app/stores/viewStore';

describe('viewStore', () => {
  it('steps zoom through the preset list and clamps', () => {
    const s = useViewStore.getState();
    s.setZoom(1);
    s.zoomIn();
    expect(useViewStore.getState().zoom).toBe(1.25);
    s.setZoom(0.25);
    s.zoomOut();
    expect(useViewStore.getState().zoom).toBe(0.25);
    s.setZoom(20);
    expect(useViewStore.getState().zoom).toBe(8);
    expect(useViewStore.getState().zoomMode).toBe('custom');
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(nextZoomStep(1.1, 1)).toBe(1.25);
    expect(nextZoomStep(1.1, -1)).toBe(1);
  });

  it('toggles the left panel', () => {
    const s = useViewStore.getState();
    s.setLeftPanel('pages');
    s.toggleLeftPanel('pages');
    expect(useViewStore.getState().leftPanel).toBeNull();
    s.toggleLeftPanel('bookmarks');
    expect(useViewStore.getState().leftPanel).toBe('bookmarks');
  });

  it('switches tools and tabs', () => {
    const s = useViewStore.getState();
    s.setTool('select');
    s.setTab('review');
    expect(useViewStore.getState()).toMatchObject({ tool: 'select', tab: 'review' });
    s.goToPage(3);
    expect(useViewStore.getState().currentPage).toBe(3);
    expect(useViewStore.getState().scrollTarget?.page).toBe(3);
  });
});
