// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { attachToCurrentDocument, detachEditor, editorStore } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { extractPageText } from '@/engine/pdfium/text';
import { listenEditorHotkeys } from '@/app/editor/editor-hotkeys';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import { listenKeyboardShortcuts } from '@/app/hooks/keyboardShortcuts';
import { initI18n } from '@/app/i18n.svelte';

let surface: PdfAgentSurface;
beforeAll(() => initI18n());
afterEach(async () => {
  await cleanupSvelte();
  for (const stop of stops.splice(0)) stop();
  surface?.dispose();
  detachEditor();
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
});
const stops: (() => void)[] = [];
function bindKeyboard() {
  stops.push(listenKeyboardShortcuts(), listenEditorHotkeys());
}
const text = () => extractPageText(documentStore.getState().doc!, 0);
async function setup() {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  await attachToCurrentDocument();
  viewStore.getState().setTool('edit');
  surface = createPdfAgentSurface();
  await surface.inspect({});
  await surface.beginRun({ runId: 'run', attachmentIds: [] });
  expect(
    await surface.execute({
      runId: 'run',
      call: {
        id: 'replace',
        name: 'pdf_text_replace',
        input: { page: 1, find: 'One True', replacement: 'AI EDIT' },
      },
    }),
  ).toMatchObject({ ok: true, value: { mutated: true } });
  await surface.endRun({ runId: 'run' });
  await attachToCurrentDocument();
}

it('PDF edit-mode shortcuts undo manual text then AI edits without leaving edit mode', async () => {
  await setup();
  bindKeyboard();
  const target = readPage(editorStore, 0).runs.find((run) => run.text.includes('AI EDIT'))!;
  flushSync(() =>
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: target.id,
        nextText: 'Hello LATER MANUAL PDF',
      }),
    ),
  );
  flushSync();
  expect(await surface.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'not-latest' });
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello AI EDIT Doc'));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello One True Doc'));
  await attachToCurrentDocument();
  flushSync();
  expect(viewStore.getState().tool).toBe('edit');
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello AI EDIT Doc'));
  expect(viewStore.getState().tool).toBe('edit');
});

it('PDF quick access undoes and redoes AI text changes', async () => {
  await setup();
  const view = renderSvelte(Ribbon, {});
  expect(view.getByRole('button', { name: 'Undo' })).toBeEnabled();
  fireEvent.click(view.getByRole('button', { name: 'Undo' }));
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello One True Doc'));
  await attachToCurrentDocument();
  flushSync();
  expect(view.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(view.getByRole('button', { name: 'Redo' })).toBeEnabled();
  fireEvent.click(view.getByRole('button', { name: 'Redo' }));
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello AI EDIT Doc'));
  await attachToCurrentDocument();
  flushSync();
  expect(view.getByRole('button', { name: 'Undo' })).toBeEnabled();
  expect(view.getByRole('button', { name: 'Redo' })).toBeDisabled();
  expect(viewStore.getState().tool).toBe('edit');
});

it('PDF manual text after Undo discards the previous document redo branch', async () => {
  await setup();
  expect(await surface.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  await attachToCurrentDocument();
  const view = renderSvelte(Ribbon, {});
  bindKeyboard();
  const target = readPage(editorStore, 0).runs.find((run) => run.text.includes('One True'))!;
  flushSync(() =>
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: target.id,
        nextText: 'Hello NEW BRANCH PDF',
      }),
    ),
  );
  flushSync();
  expect(view.getByRole('button', { name: 'Redo' })).toBeDisabled();
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
  flushSync();
  await Promise.resolve();
  flushSync();
  expect(text()).toContain('Hello NEW BRANCH PDF');
});
