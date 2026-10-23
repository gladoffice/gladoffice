// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorStore } from '@/engine/text/store/EditorStore';
import { listenEditorKeyboardShortcuts } from '@/app/editor/hooks/editorKeyboardShortcuts';

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  document.body.replaceChildren();
});

function listen() {
  const calls = { escape: vi.fn(), remove: vi.fn(), undo: vi.fn() };
  const store = { selection: { value: { runIds: ['run'], imageIds: [] } } } as unknown as EditorStore;
  stop = listenEditorKeyboardShortcuts({
    store,
    onUndo: calls.undo,
    onRedo: () => {},
    onSave: () => {},
    onDelete: calls.remove,
    onDuplicate: () => {},
    onSelectAll: () => {},
    onToggleHelp: () => {},
    onOpenFind: () => {},
    onFindNext: () => {},
    onEscape: calls.escape,
    onMergeSelection: () => {},
  });
  return calls;
}

function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

it('editor shortcuts leave keys in an open modal dialog to the dialog', () => {
  const calls = listen();
  const dialog = document.body.appendChild(document.createElement('dialog'));
  const close = dialog.appendChild(document.createElement('button'));
  dialog.showModal();
  close.focus();
  expect(press(close, 'Escape').defaultPrevented).toBe(false);
  expect(press(close, 'Delete').defaultPrevented).toBe(false);
  expect(press(close, 'z', { ctrlKey: true }).defaultPrevented).toBe(false);
  expect(calls.escape).not.toHaveBeenCalled();
  expect(calls.remove).not.toHaveBeenCalled();
  expect(calls.undo).not.toHaveBeenCalled();
});

it('editor shortcuts still handle Escape and Delete on the page', () => {
  const calls = listen();
  expect(press(document.body, 'Escape').defaultPrevented).toBe(true);
  expect(press(document.body, 'Delete').defaultPrevented).toBe(true);
  expect(calls.escape).toHaveBeenCalledOnce();
  expect(calls.remove).toHaveBeenCalledOnce();
});
