// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PageStage from '@/app/components/stage/PageStage.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore, type Tool } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { protectActions } from '@/app/protect/protectActions';
import { createBlankDocument } from '@/engine/pdfium/create';
import { deviceRectToPage } from '@/engine/pdfium/coords';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';

// Preserve the production stage and real PDFium geometry; painting requires a browser worker.
vi.mock('@/app/render/renderQueue', () => ({
  enqueueRender: () => Promise.resolve(null),
  cancelRender() {},
  RenderCancelled: class extends Error {},
}));

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 390 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 600 : 0;
  });
  uiStore.setState({ dialog: null });
  viewStore.setState({
    readingKey: null,
    facing: false,
    zoom: 1,
    zoomMode: 'custom',
    currentPage: 0,
    scrollTarget: null,
    tool: 'hand',
    tab: 'home',
  });
  await documentStore.getState().openBytes({
    name: 'pointer-cancel.pdf',
    bytes: await createBlankDocument(1, { width: 600, height: 800 }),
  });
});

afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  uiStore.setState({ dialog: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function openStage(tool: Tool) {
  viewStore.getState().setTool(tool);
  const view = renderSvelte(PageStage, {});
  const stage = view.getByTestId('page-stage');
  const canvas = view.getByTestId('page-0').querySelector('canvas')!;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 24, 600, 800));
  const capture = vi.fn();
  Object.defineProperty(canvas, 'setPointerCapture', { configurable: true, value: capture });
  return { view, stage, canvas, capture };
}

function pointer(
  target: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  values: Partial<PointerEventInit> = {},
) {
  // Do not replace PointerEvent with MouseEvent: cancellation must follow the real pointer path.
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
    pointerId: 7,
    pointerType: 'touch',
    isPrimary: true,
    clientX: 44,
    clientY: 44,
    ...values,
  });
  expect(event.pointerType).toBe('touch');
  expect(event.pointerId).toBe(7);
  flushSync(() => target.dispatchEvent(event));
}

it.each(['link', 'sign', 'redact-area'] as const)(
  'PDF stage pointer cancellation abandons rectangle tools without committing: %s',
  (tool) => {
    const mark = vi.spyOn(protectActions, 'markArea').mockResolvedValue(true);
    const { stage, canvas, capture } = openStage(tool);
    const document = documentStore.getState().doc!;
    const before = document.save();
    const preview = () => stage.querySelector('[data-testid="stage-preview"]');

    pointer(canvas, 'pointerdown');
    pointer(canvas, 'pointermove', { clientX: 124, clientY: 104 });
    expect(capture).toHaveBeenCalledWith(7);
    expect(preview()).not.toBeNull();
    pointer(canvas, 'pointercancel', { clientX: 124, clientY: 104 });
    expect(uiStore.getState().dialog).toBeNull();
    expect(mark).not.toHaveBeenCalled();
    expect(preview()).toBeNull();
    expect(stage).not.toHaveClass('grabbing');
    expect(documentStore.getState().dirty).toBe(false);
    expect(document.save()).toEqual(before);

    pointer(canvas, 'pointermove', { clientX: 180, clientY: 170 });
    pointer(canvas, 'pointerup');
    expect(uiStore.getState().dialog).toBeNull();
    expect(mark).not.toHaveBeenCalled();
    expect(preview()).toBeNull();

    // A fresh release still follows the original per-tool dispatch and page conversion.
    pointer(canvas, 'pointerdown');
    pointer(canvas, 'pointermove', { clientX: 124, clientY: 104 });
    pointer(canvas, 'pointerup');
    const rect = deviceRectToPage(document, 0, 20, 20, 100, 80, 1);
    if (tool === 'redact-area') {
      expect(mark).toHaveBeenCalledExactlyOnceWith(0, rect);
      expect(uiStore.getState().dialog).toBeNull();
    } else {
      expect(uiStore.getState().dialog).toEqual({
        kind: tool,
        payload:
          tool === 'sign'
            ? {
                pageObject: document.m.EPDFDoc_GetPageObjectNumberByIndex(document.handle, 0),
                rect,
              }
            : { pageIndex: 0, rect },
      });
      expect(mark).not.toHaveBeenCalled();
    }
    expect(preview()).toBeNull();
  },
);

it('PDF stage pointer cancellation does not open an invisible signature dialog', () => {
  const { canvas } = openStage('sign');
  pointer(canvas, 'pointerdown');
  pointer(canvas, 'pointercancel');
  pointer(canvas, 'pointerup');
  expect(uiStore.getState().dialog).toBeNull();
  pointer(canvas, 'pointerdown');
  pointer(canvas, 'pointerup');
  expect(uiStore.getState().dialog).toEqual({ kind: 'sign', payload: { pageIndex: 0 } });
});

it('PDF stage pointer cancellation ends hand panning and permits a fresh gesture', () => {
  const { stage, canvas } = openStage('hand');
  stage.scrollLeft = 100;
  stage.scrollTop = 200;
  pointer(canvas, 'pointerdown');
  expect(stage).toHaveClass('grabbing');
  pointer(canvas, 'pointermove', { clientX: 84, clientY: 74 });
  expect(stage.scrollLeft).toBe(60);
  expect(stage.scrollTop).toBe(170);
  pointer(canvas, 'pointercancel');
  expect(stage).toHaveClass('grab');
  expect(stage).not.toHaveClass('grabbing');
  pointer(canvas, 'pointermove', { clientX: 144, clientY: 144 });
  pointer(canvas, 'pointerup');
  expect(stage.scrollLeft).toBe(60);
  expect(stage.scrollTop).toBe(170);
  pointer(canvas, 'pointerdown');
  pointer(canvas, 'pointermove', { clientX: 54, clientY: 64 });
  pointer(canvas, 'pointerup');
  expect(stage.scrollLeft).toBe(50);
  expect(stage.scrollTop).toBe(150);
  expect(stage).toHaveClass('grab');
  expect(uiStore.getState().dialog).toBeNull();
  expect(documentStore.getState().dirty).toBe(false);
});
