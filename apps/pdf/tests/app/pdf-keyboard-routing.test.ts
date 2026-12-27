// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { fireEvent, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listenKeyboardShortcuts } from '@/app/hooks/keyboardShortcuts';
import { viewStore } from '@/app/stores/viewStore';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { uiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
let stop: () => void;
function setup() {
  document.body.innerHTML = `
    <div data-testid="page-stage" tabindex="0"></div>
    <div data-testid="pages-panel">
      <button data-testid="thumb-0">First</button>
      <button data-testid="thumb-2">Third</button>
    </div>
    <input aria-label="Field" />
    <button>Action</button>`;
  stop = listenKeyboardShortcuts();
  return within(document.body);
}
beforeEach(async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'keys.pdf', bytes: await createBlankDocument(4) });
  viewStore.setState({ currentPage: 0, facing: true, tool: 'hand' });
  uiStore.setState({ dialog: null });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.restoreAllMocks();
});
it('PDF keyboard routing navigates rows and moves focused thumbnails through the real hook', () => {
  const view = setup();
  const first = view.getByTestId('thumb-0');
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(viewStore.getState().currentPage).toBe(2);
  expect(view.getByTestId('thumb-2')).toHaveFocus();
  expect(viewStore.getState().selectedPages).toEqual([2]);
  const stage = view.getByTestId('page-stage');
  fireEvent.keyDown(stage, { key: 'PageDown' });
  expect(stage.scrollTop).toBe(540);
});
it('PDF keyboard navigation respects form, editor, dialog and button ownership', () => {
  const view = setup();
  fireEvent.keyDown(view.getByRole('textbox'), { key: 'ArrowRight' });
  fireEvent.keyDown(view.getByTestId('page-stage'), { key: 'ArrowRight', isComposing: true });
  fireEvent.keyDown(view.getByRole('button', { name: 'Action' }), { key: ' ' });
  expect(viewStore.getState().currentPage).toBe(0);
  expect(view.getByTestId('page-stage').scrollTop).toBe(0);
  uiStore.getState().openDialog('print');
  fireEvent.keyDown(view.getByTestId('page-stage'), { key: 'ArrowRight' });
  expect(viewStore.getState().currentPage).toBe(0);
});

it('PDF global print retains its existing shortcut while a form field is focused', () => {
  const view = setup();
  fireEvent.keyDown(view.getByRole('textbox'), { key: 'p', ctrlKey: true });
  expect(uiStore.getState().dialog?.kind).toBe('print');
});
it('PDF prints and finds on a layout without Latin letters', () => {
  const view = setup();
  fireEvent.keyDown(view.getByTestId('page-stage'), { key: 'а', code: 'KeyF', ctrlKey: true });
  expect(annotationStore.getState().findOpen).toBe(true);
  annotationStore.getState().setFindOpen(false);
  fireEvent.keyDown(view.getByTestId('page-stage'), { key: 'з', code: 'KeyP', ctrlKey: true });
  expect(uiStore.getState().dialog?.kind).toBe('print');
});
it('PDF H and V choose the hand and Select on any layout and with Caps Lock, not with Alt or Shift', () => {
  const stage = setup().getByTestId('page-stage');
  const tool = (init: KeyboardEventInit) => {
    fireEvent.keyDown(stage, init);
    return viewStore.getState().tool;
  };
  expect(tool({ key: 'м', code: 'KeyV' })).toBe('select');
  expect(tool({ key: 'р', code: 'KeyH' })).toBe('hand');
  expect(tool({ key: 'V', code: 'KeyV' })).toBe('select');
  expect(tool({ key: '˙', code: 'KeyH', altKey: true })).toBe('select');
  expect(tool({ key: 'H', code: 'KeyH', shiftKey: true })).toBe('select');
  // Dvorak types a D on the H place
  expect(tool({ key: 'd', code: 'KeyH' })).toBe('select');
});
it('PDF Ctrl+0 fits width and height, Ctrl+Alt+0 fits the width and Ctrl+Alt+1 zooms to 100 %, by key code', () => {
  const view = setup();
  const stage = view.getByTestId('page-stage');
  viewStore.setState({ zoom: 0.5, zoomMode: 'custom' });
  fireEvent.keyDown(stage, { key: '0', code: 'Digit0', ctrlKey: true });
  expect(viewStore.getState().zoomMode).toBe('fit-page');
  // Alt+0 types another character on some layouts: the key code decides
  fireEvent.keyDown(stage, { key: 'º', code: 'Digit0', ctrlKey: true, altKey: true });
  expect(viewStore.getState().zoomMode).toBe('fit-width');
  fireEvent.keyDown(stage, { key: '¡', code: 'Digit1', ctrlKey: true, altKey: true });
  expect(viewStore.getState()).toMatchObject({ zoom: 1, zoomMode: 'custom' });
  // Ctrl+1 is left to the browser
  viewStore.setState({ zoom: 0.5 });
  const plain = fireEvent.keyDown(stage, { key: '1', code: 'Digit1', ctrlKey: true });
  expect(plain).toBe(true);
  expect(viewStore.getState().zoom).toBe(0.5);
  // not while typing in a field
  fireEvent.keyDown(view.getByRole('textbox'), {
    key: '0',
    code: 'Digit0',
    ctrlKey: true,
    altKey: true,
  });
  expect(viewStore.getState().zoomMode).toBe('custom');
});

it('PDF Ctrl+= and Ctrl++ zoom in one step, Ctrl+- zooms out, and nothing zooms without a document', () => {
  const view = setup();
  const stage = view.getByTestId('page-stage');
  viewStore.setState({ zoom: 1, zoomMode: 'fit-page' });
  expect(fireEvent.keyDown(stage, { key: '=', code: 'Equal', ctrlKey: true })).toBe(false);
  expect(viewStore.getState()).toMatchObject({ zoom: 1.25, zoomMode: 'custom' });
  fireEvent.keyDown(stage, { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true });
  expect(viewStore.getState().zoom).toBe(1.5);
  expect(fireEvent.keyDown(stage, { key: '-', code: 'Minus', ctrlKey: true })).toBe(false);
  expect(viewStore.getState().zoom).toBe(1.25);
  // the last step holds
  viewStore.setState({ zoom: 8 });
  fireEvent.keyDown(stage, { key: '=', code: 'Equal', ctrlKey: true });
  expect(viewStore.getState().zoom).toBe(8);
  // without the modifier the key is left alone
  viewStore.setState({ zoom: 1 });
  expect(fireEvent.keyDown(stage, { key: '=', code: 'Equal' })).toBe(true);
  expect(viewStore.getState().zoom).toBe(1);
  documentStore.getState().close();
  expect(fireEvent.keyDown(stage, { key: '=', code: 'Equal', ctrlKey: true })).toBe(true);
  expect(viewStore.getState().zoom).toBe(1);
});

it('PDF zoom respects fields and digit positions', () => {
  const view = setup();
  const stage = view.getByTestId('page-stage');
  viewStore.setState({ zoom: 2, zoomMode: 'custom' });
  for (const key of ['+', '-', '0'])
    expect.soft(fireEvent.keyDown(view.getByRole('textbox'), { key, ctrlKey: true })).toBe(true);
  expect.soft(viewStore.getState()).toMatchObject({ zoom: 2, zoomMode: 'custom' });
  viewStore.setState({ zoomMode: 'custom' });
  fireEvent.keyDown(stage, { key: 'à', code: 'Digit0', ctrlKey: true });
  expect.soft(viewStore.getState().zoomMode).toBe('fit-page');
  fireEvent.keyDown(stage, { key: '1', code: 'Numpad1', altKey: true, metaKey: true });
  expect(viewStore.getState().zoom).toBe(1);
});
