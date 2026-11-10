// SPDX-License-Identifier: Apache-2.0
// One history for text edits and document operations (docs/spec/pdf-source-lifetime.md,
// "Undo and redo").
import { flushSync } from 'svelte';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { viewStore } from '@/app/stores/viewStore';
import {
  attachToCurrentDocument,
  detachEditor,
  editorStore,
  exitEditMode,
} from '@/app/editor/editorSession';
import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';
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

async function typeText(next: string) {
  await attachToCurrentDocument();
  viewStore.getState().setTool('edit');
  const target = readPage(editorStore, 0).runs.find((run) => run.text.includes('One True'))!;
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
