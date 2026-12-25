// SPDX-License-Identifier: Apache-2.0
// One history for text edits and document operations (docs/spec/pdf-source-lifetime.md,
// "Undo and redo").
import { readFileSync } from 'node:fs';
import { flushSync } from 'svelte';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import {
  attachToCurrentDocument,
  detachEditor,
  editorStore,
  exitEditMode,
} from '@/app/editor/editorSession';
import { blocked, redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';
import { pageActions } from '@/app/document/pageActions';
import { listenKeyboardShortcuts } from '@/app/hooks/keyboardShortcuts';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { extractPageText } from '@/engine/pdfium/text';

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  detachEditor();
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
});

const text = () => extractPageText(documentStore.getState().doc!, 0);
const rotation = () => documentStore.getState().doc!.pageInfo(0).rotation;

async function open() {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
}

async function typeText(next: string, from = 'One True') {
  await attachToCurrentDocument();
  viewStore.getState().setTool('edit');
  const target = readPage(editorStore, 0).runs.find((run) => run.text.includes(from))!;
  flushSync(() =>
    editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: target.id, nextText: next })),
  );
  expect(text()).toContain(next);
}

it('PDF Ctrl+Z outside edit mode undoes the newest text edit before an older page operation', async () => {
  await open();
  expect(await pageActions.rotate([0], 1)).toBe(true);
  await typeText('Hello TYPED Doc');
  exitEditMode();
  stops.push(listenKeyboardShortcuts());
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  await waitFor(() => expect(text()).toContain('Hello One True Doc'));
  expect(rotation()).toBe(1);
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
  await waitFor(() => expect(text()).toContain('Hello TYPED Doc'));
  expect(rotation()).toBe(1);
});

it('PDF text edits made before a page operation stay their own undo step', async () => {
  await open();
  await typeText('Hello TYPED Doc');
  expect(await pageActions.rotate([0], 1)).toBe(true);
  expect(documentStore.getState().dirty).toBe(true);
  await attachToCurrentDocument();
  expect(await undoEditorOp()).toBe(true);
  expect(rotation()).toBe(0);
  expect(text()).toContain('Hello TYPED Doc');
  await attachToCurrentDocument();
  expect(await undoEditorOp()).toBe(true);
  expect(text()).toContain('Hello One True Doc');
  expect(historyStore.getState().past).toHaveLength(0);
  expect(await redoEditorOp()).toBe(true);
  expect(text()).toContain('Hello TYPED Doc');
  expect(rotation()).toBe(0);
  expect(await redoEditorOp()).toBe(true);
  expect(text()).toContain('Hello TYPED Doc');
  expect(rotation()).toBe(1);
});

it('PDF undo keys pressed while the restore after a text edit still runs all count', async () => {
  const bytes = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  // back upright, so the text reads in order
  expect(await pageActions.rotate([0], 1)).toBe(true);
  expect(await pageActions.rotate([0], -1)).toBe(true);
  await typeText('lazy cat', 'lazy dog');
  // a small file is restored within one task; a large one, finished in a worker, takes many
  const { replaceBytes } = documentStore.getState();
  let goOn!: () => void;
  const held = new Promise<void>((resolve) => (goOn = resolve));
  const restore = vi.fn<typeof replaceBytes>(async (...args) => {
    await held;
    return replaceBytes(...args);
  });
  documentStore.setState({ replaceBytes: restore });
  stops.push(() => documentStore.setState({ replaceBytes }));
  // the text, then the second rotation
  const undos = [undoEditorOp(), undoEditorOp()];
  await vi.waitFor(() => expect(restore).toHaveBeenCalledOnce());
  expect(blocked()).toBe(true);
  expect(uiStore.getState().inert).toBe(true);
  undos.push(undoEditorOp());
  goOn();
  expect(await Promise.all(undos)).toEqual([true, true, true]);
  expect(historyStore.getState().past).toHaveLength(0);
  expect(text()).toContain('lazy dog');
});

it('PDF redo after undoing past text edits into a page operation restores the text edits', async () => {
  await open();
  expect(await pageActions.rotate([0], 1)).toBe(true);
  await typeText('Hello TYPED Doc');
  expect(await undoEditorOp()).toBe(true);
  expect(text()).toContain('Hello One True Doc');
  expect(await undoEditorOp()).toBe(true);
  expect(rotation()).toBe(0);
  await attachToCurrentDocument();
  expect(await redoEditorOp()).toBe(true);
  expect(rotation()).toBe(1);
  expect(text()).toContain('Hello One True Doc');
  await attachToCurrentDocument();
  expect(await redoEditorOp()).toBe(true);
  expect(text()).toContain('Hello TYPED Doc');
  expect(rotation()).toBe(1);
});
