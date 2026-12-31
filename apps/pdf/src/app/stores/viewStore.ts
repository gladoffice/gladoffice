// SPDX-License-Identifier: Apache-2.0
import { createStore } from '@/app/stores/store.svelte';
import {
  clampSidebarWidth,
  loadViewPreferences,
  saveViewPreferences,
} from '@/app/preferences/view-preferences';

export type AnnotTool =
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'squiggly'
  | 'note'
  | 'textbox'
  | 'callout'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'polygon'
  | 'polyline'
  | 'ink'
  | 'eraser'
  | 'stamp';
export type FormTool =
  | 'field-text'
  | 'field-checkbox'
  | 'field-radio'
  | 'field-combo'
  | 'field-list'
  | 'field-button'
  | 'field-signature';
export type ProtectTool = 'sign' | 'redact-text' | 'redact-area';
export type Tool =
  | 'hand'
  | 'select'
  | 'edit'
  | 'addText'
  | 'link'
  | 'crop'
  /** marks for an AI (docs/spec/ai.md, PDF editor), on while Annotate is */
  | 'annotate'
  | AnnotTool
  | FormTool
  | ProtectTool;
/** Tools that drag a rectangle on the page stage. */
export const RECT_TOOLS: readonly Tool[] = ['link', 'sign', 'redact-area'];
export function isFormTool(t: Tool): t is FormTool {
  return t.startsWith('field-');
}
const ANNOT_TOOLS: readonly AnnotTool[] = [
  'highlight',
  'underline',
  'strikeout',
  'squiggly',
  'note',
  'textbox',
  'callout',
  'rect',
  'ellipse',
  'line',
  'arrow',
  'polygon',
  'polyline',
  'ink',
  'eraser',
  'stamp',
];
export const MARKUP_TOOLS: readonly AnnotTool[] = [
  'highlight',
  'underline',
  'strikeout',
  'squiggly',
];
export function isAnnotTool(t: Tool): t is AnnotTool {
  return (ANNOT_TOOLS as readonly string[]).includes(t);
}
export type RibbonTab = 'home' | 'pages' | 'edit' | 'review' | 'forms' | 'protect' | 'convert';
export type LeftPanel = 'pages' | 'bookmarks' | 'attachments' | 'signatures' | 'comments';
export type ZoomMode = 'custom' | 'fit-width' | 'fit-page';

export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

interface ViewState {
  facing: boolean;
  setFacing(value: boolean): void;
  readingKey: string | null;
  setReadingKey(id: string | null): void;
  zoom: number;
  zoomMode: ZoomMode;
  currentPage: number;
  /** Set to request the stage to scroll to a page; the stage clears it. */
  scrollTarget: { page: number; nonce: number; fraction?: number } | null;
  tool: Tool;
  tab: RibbonTab;
  leftPanel: LeftPanel | null;
  rightPanel: boolean;
  sidebarWidth: number;
  setSidebarWidth(width: number): void;
  night: boolean;
  ribbonCollapsed: boolean;
  setNight(value: boolean): void;
  setRibbonCollapsed(value: boolean): void;
  /** Pages selected in the Pages pane (0-based). */
  selectedPages: number[];

  setZoom(zoom: number): void;
  zoomIn(): void;
  zoomOut(): void;
  setZoomMode(mode: ZoomMode): void;
  setCurrentPage(index: number): void;
  goToPage(index: number, fraction?: number): void;
  setTool(tool: Tool): void;
  setTab(tab: RibbonTab): void;
  setLeftPanel(panel: LeftPanel | null): void;
  toggleLeftPanel(panel: LeftPanel): void;
  setRightPanel(open: boolean): void;
  setSelectedPages(pages: number[]): void;
  /** Click semantics: plain = only this page, ctrl = toggle, shift = range from the current page. */
  selectPage(index: number, mode: 'single' | 'toggle' | 'range'): void;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function nextZoomStep(zoom: number, direction: 1 | -1): number {
  if (direction > 0) {
    const next = ZOOM_STEPS.find((z) => z > zoom + 1e-6);
    return next ?? MAX_ZOOM;
  }
  const prev = [...ZOOM_STEPS].reverse().find((z) => z < zoom - 1e-6);
  return prev ?? ZOOM_STEPS[0]!;
}

export const viewStore = createStore<ViewState>((set, get) => ({
  facing: false,
  setFacing(facing) {
    set({ facing });
  },
  readingKey: null,
  setReadingKey(readingKey) {
    set({ readingKey });
  },
  zoom: 1,
  zoomMode: 'fit-width',
  currentPage: 0,
  scrollTarget: null,
  tool: 'hand',
  tab: 'home',
  leftPanel: 'pages',
  rightPanel: false,
  sidebarWidth: loadViewPreferences().sidebarWidth,
  night: loadViewPreferences().night,
  ribbonCollapsed: loadViewPreferences().ribbonCollapsed,
  setNight(night) {
    set({ night });
    saveViewPreferences({ night });
  },
  setRibbonCollapsed(ribbonCollapsed) {
    set({ ribbonCollapsed });
    saveViewPreferences({ ribbonCollapsed });
  },
  setSidebarWidth(width) {
    const sidebarWidth = clampSidebarWidth(width, globalThis.innerWidth ?? 1024);
    if (get().sidebarWidth === sidebarWidth) return;
    set({ sidebarWidth });
    saveViewPreferences({ sidebarWidth });
  },
  selectedPages: [],

  setZoom(zoom) {
    set({ zoom: clampZoom(zoom), zoomMode: 'custom' });
  },
  zoomIn() {
    set({ zoom: clampZoom(nextZoomStep(get().zoom, 1)), zoomMode: 'custom' });
  },
  zoomOut() {
    set({ zoom: clampZoom(nextZoomStep(get().zoom, -1)), zoomMode: 'custom' });
  },
  setZoomMode(mode) {
    set({ zoomMode: mode });
  },
  setCurrentPage(index) {
    if (get().currentPage !== index) set({ currentPage: index });
  },
  goToPage(index, fraction) {
    set({
      currentPage: index,
      scrollTarget: {
        page: index,
        nonce: Date.now() + Math.random(),
        ...(fraction === undefined ? {} : { fraction: Math.max(0, Math.min(1, fraction)) }),
      },
    });
  },
  setTool(tool) {
    set({ tool });
  },
  setTab(tab) {
    set({ tab, ribbonCollapsed: false });
    saveViewPreferences({ ribbonCollapsed: false });
  },
  setLeftPanel(panel) {
    set({ leftPanel: panel });
  },
  toggleLeftPanel(panel) {
    set({ leftPanel: get().leftPanel === panel ? null : panel });
  },
  setRightPanel(open) {
    set({ rightPanel: open });
  },
  setSelectedPages(selectedPages) {
    set({ selectedPages: [...new Set(selectedPages)].sort((a, b) => a - b) });
  },
  selectPage(index, mode) {
    const { selectedPages, currentPage } = get();
    if (mode === 'toggle') {
      const next = selectedPages.includes(index)
        ? selectedPages.filter((p) => p !== index)
        : [...selectedPages, index];
      set({ selectedPages: next.sort((a, b) => a - b) });
    } else if (mode === 'range') {
      const anchor = selectedPages.length ? selectedPages[0]! : currentPage;
      const [a, b] = anchor < index ? [anchor, index] : [index, anchor];
      set({ selectedPages: Array.from({ length: b - a + 1 }, (_, k) => a + k) });
    } else {
      set({ selectedPages: [index] });
    }
  },
}));
