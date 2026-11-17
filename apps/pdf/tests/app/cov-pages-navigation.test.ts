// SPDX-License-Identifier: Apache-2.0
// Hand tool (ribbon and H), Escape, the status bar's Previous page and the Links tool,
// asserted on the view state, the panned stage and the saved link.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import PageStage from '@/app/components/stage/PageStage.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import LinkDialog from '@/app/components/dialogs/LinkDialog.svelte';
import { initI18n, changeLanguage } from '@/app/i18n';
import { listenKeyboardShortcuts } from '@/app/hooks/keyboardShortcuts';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { createBlankDocument } from '@/engine/pdfium/create';
import { deviceRectToPage } from '@/engine/pdfium/coords';
import { readLinks } from '@/engine/pdfium/links';
import { PdfDocument } from '@/engine/pdfium/document';

// The stage keeps production geometry; painting needs a browser worker.
vi.mock('@/app/render/renderQueue', () => ({
  enqueueRender: () => Promise.resolve(null),
  cancelRender() {},
  RenderCancelled: class extends Error {},
}));

let stopKeys: (() => void) | undefined;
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
  uiStore.setState({ dialog: null, busy: null });
  annotationStore.setState({
    selected: null,
    textSelection: null,
    imageSelection: null,
    findOpen: false,
  });
  viewStore.setState({
    readingKey: null,
    facing: false,
    zoom: 1,
    zoomMode: 'custom',
    currentPage: 0,
    scrollTarget: null,
    tool: 'select',
    tab: 'home',
    ribbonCollapsed: false,
  });
  await documentStore.getState().openBytes({
    name: 'navigation.pdf',
    bytes: await createBlankDocument(3, { width: 600, height: 800 }),
  });
});
afterEach(async () => {
  stopKeys?.();
  stopKeys = undefined;
  await cleanupSvelte();
  documentStore.getState().close();
  uiStore.setState({ dialog: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function stage() {
  const view = renderSvelte(PageStage, {});
  const stageEl = view.getByTestId('page-stage');
  const canvas = view.getByTestId('page-0').querySelector('canvas')!;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(24, 24, 600, 800));
  Object.defineProperty(canvas, 'setPointerCapture', { configurable: true, value: () => {} });
  return { stage: stageEl, canvas };
}
function pointer(target: HTMLElement, type: string, clientX: number, clientY: number) {
  flushSync(() =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        pointerId: 3,
        pointerType: 'mouse',
        clientX,
        clientY,
      }),
    ),
  );
}
const key = (target: EventTarget, init: KeyboardEventInit) =>
  flushSync(() => fireEvent.keyDown(target as Element, init));

it('PDF ribbon Hand makes the hand tool active and dragging the page pans the stage', () => {
  const ribbon = renderSvelte(Ribbon, {});
  const hand = ribbon.getByTestId('tool-hand');
  expect(hand).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(hand);
  flushSync();
  expect(viewStore.getState().tool).toBe('hand');
  expect(hand).toHaveAttribute('aria-pressed', 'true');
  const { stage: el, canvas } = stage();
  expect(el).toHaveClass('grab');
  el.scrollLeft = 100;
  el.scrollTop = 200;
  pointer(canvas, 'pointerdown', 50, 50);
  expect(el).toHaveClass('grabbing');
  pointer(canvas, 'pointermove', 20, 10);
  pointer(canvas, 'pointerup', 20, 10);
  expect(el.scrollLeft).toBe(130);
  expect(el.scrollTop).toBe(240);
  expect(el).toHaveClass('grab');
  expect(documentStore.getState().dirty).toBe(false);
});

it('PDF H key chooses the hand tool except while typing in a field', () => {
  document.body.innerHTML = '<input aria-label="Field" /><div tabindex="0" id="page"></div>';
  stopKeys = listenKeyboardShortcuts();
  key(document.querySelector('input')!, { key: 'h' });
  expect(viewStore.getState().tool).toBe('select');
  key(document.getElementById('page')!, { key: 'h' });
  expect(viewStore.getState().tool).toBe('hand');
});

it('PDF Escape closes Find, then deselects, clears the text and image selection, then returns to Hand', () => {
  document.body.innerHTML = '<div tabindex="0" id="page"></div>';
  stopKeys = listenKeyboardShortcuts();
  const page = document.getElementById('page')!;
  const annot = annotationStore.getState();
  annot.setFindOpen(true);
  annot.select({ pageIndex: 0, index: 0 } as never);
  annot.setTextSelection({ pageIndex: 0, start: 0, count: 3 } as never);
  annot.setImageSelection({ pageIndex: 0, objectIndex: 0 } as never);
  const state = () => {
    const s = annotationStore.getState();
    return [s.findOpen, !!s.selected, !!s.textSelection, !!s.imageSelection];
  };
  key(page, { key: 'Escape' });
  expect(state()).toEqual([false, true, true, true]);
  key(page, { key: 'Escape' });
  expect(state()).toEqual([false, false, true, true]);
  key(page, { key: 'Escape' });
  expect(state()).toEqual([false, false, false, true]);
  key(page, { key: 'Escape' });
  expect(state()).toEqual([false, false, false, false]);
  expect(viewStore.getState().tool).toBe('select');
  key(page, { key: 'Escape' });
  expect(viewStore.getState().tool).toBe('hand');
  key(page, { key: 'Escape' });
  expect(viewStore.getState().tool).toBe('hand');
});

it('PDF status bar Previous page steps back and stops at the first page', () => {
  viewStore.setState({ currentPage: 2 });
  const bar = renderSvelte(StatusBar, {});
  const previous = bar.getByTestId('page-previous');
  fireEvent.click(previous);
  flushSync();
  expect(viewStore.getState().currentPage).toBe(1);
  fireEvent.click(previous);
  flushSync();
  expect(viewStore.getState().currentPage).toBe(0);
  expect(previous).toBeDisabled();
});

it('PDF Links tool draws a rectangle that opens the link dialog and saves the link', async () => {
  viewStore.setState({ tab: 'pages', tool: 'hand' });
  const ribbon = renderSvelte(Ribbon, {});
  const links = ribbon.getByTestId('layout-links');
  fireEvent.click(links);
  flushSync();
  expect(viewStore.getState().tool).toBe('link');
  expect(links).toHaveAttribute('aria-pressed', 'true');
  const { stage: el, canvas } = stage();
  expect(el).toHaveClass('crosshair');
  pointer(canvas, 'pointerdown', 44, 44);
  pointer(canvas, 'pointermove', 124, 104);
  pointer(canvas, 'pointerup', 124, 104);
  const doc = documentStore.getState().doc!;
  const rect = deviceRectToPage(doc, 0, 20, 20, 100, 80, 1);
  const dialog = uiStore.getState().dialog;
  expect(dialog).toEqual({ kind: 'link', payload: { pageIndex: 0, rect } });
  const onClose = vi.fn();
  const form = renderSvelte(LinkDialog, { onClose, payload: dialog!.payload } as never);
  fireEvent.click(form.getByRole('radio', { name: 'Open a web address' }));
  flushSync();
  fireEvent.input(form.getByTestId('link-url'), { target: { value: 'https://example.test/' } });
  flushSync();
  fireEvent.click(form.getByTestId('link-submit'));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(readLinks(saved, 0)).toEqual([
      expect.objectContaining({ rect, uri: 'https://example.test/' }),
    ]);
  } finally {
    saved.dispose();
  }
  expect(await undoDocumentOp()).toBe(true);
  expect(readLinks(documentStore.getState().doc!, 0)).toHaveLength(0);
  // a second click on Links returns to the hand tool
  fireEvent.click(links);
  flushSync();
  expect(viewStore.getState().tool).toBe('hand');
});
