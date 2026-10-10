// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKeyboardShortcuts } from '@/app/hooks/useKeyboardShortcuts';
import { useViewStore } from '@/app/stores/viewStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
function Harness() {
  useKeyboardShortcuts();
  return (
    <>
      <div data-testid="page-stage" tabIndex={0} />
      <div data-testid="pages-panel">
        <button data-testid="thumb-0">First</button>
        <button data-testid="thumb-2">Third</button>
      </div>
      <input aria-label="Field" />
      <button>Action</button>
    </>
  );
}
beforeEach(async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'keys.pdf', bytes: await createBlankDocument(4) });
  useViewStore.setState({ currentPage: 0, facing: true, tool: 'hand' });
  useUiStore.setState({ dialog: null });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
});
afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});
it('PDF keyboard routing navigates rows and moves focused thumbnails through the real hook', () => {
  const view = render(<Harness />);
  const first = view.getByTestId('thumb-0');
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(useViewStore.getState().currentPage).toBe(2);
  expect(view.getByTestId('thumb-2')).toHaveFocus();
  expect(useViewStore.getState().selectedPages).toEqual([2]);
  const stage = view.getByTestId('page-stage');
  fireEvent.keyDown(stage, { key: 'PageDown' });
  expect(stage.scrollTop).toBe(540);
});
it('PDF keyboard routing yields to form fields, IME, dialogs and focused button Space', () => {
  const view = render(<Harness />);
  fireEvent.keyDown(view.getByRole('textbox'), { key: 'ArrowRight' });
  fireEvent.keyDown(view.getByTestId('page-stage'), { key: 'ArrowRight', isComposing: true });
  fireEvent.keyDown(view.getByRole('button', { name: 'Action' }), { key: ' ' });
  expect(useViewStore.getState().currentPage).toBe(0);
  expect(view.getByTestId('page-stage').scrollTop).toBe(0);
  useUiStore.getState().openDialog('print');
  fireEvent.keyDown(view.getByTestId('page-stage'), { key: 'ArrowRight' });
  expect(useViewStore.getState().currentPage).toBe(0);
});

it('PDF global print retains its existing shortcut while a form field is focused', () => {
  const view = render(<Harness />);
  fireEvent.keyDown(view.getByRole('textbox'), { key: 'p', ctrlKey: true });
  expect(useUiStore.getState().dialog?.kind).toBe('print');
});
