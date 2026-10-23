// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { Tooltip } from 'radix-ui';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { attachToCurrentDocument, detachEditor, editorStore } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { extractPageText } from '@/engine/pdfium/text';
import { EditorHotkeys } from '@/app/editor/EditorHotkeys';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import { useKeyboardShortcuts } from '@/app/hooks/useKeyboardShortcuts';
import { initI18n } from '@/app/i18n';

let surface: PdfAgentSurface;
beforeAll(() => initI18n());
afterEach(() => {
  cleanup();
  surface?.dispose();
  detachEditor();
  useViewStore.getState().setTool('hand');
  useDocumentStore.getState().close();
});
function KeyboardBindings() {
  useKeyboardShortcuts();
  return <EditorHotkeys />;
}
const text = () => extractPageText(useDocumentStore.getState().doc!, 0);
async function setup() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('text') });
  await attachToCurrentDocument();
  useViewStore.getState().setTool('edit');
  surface = createPdfAgentSurface();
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
  render(<KeyboardBindings />);
  const target = readPage(editorStore, 0).runs.find((run) => run.text.includes('AI EDIT'))!;
  act(() =>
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
  await waitFor(() => expect(text()).toContain('Hello AI EDIT PDF'));
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello GladOffice PDF'));
  await act(() => attachToCurrentDocument());
  flushSync();
  expect(useViewStore.getState().tool).toBe('edit');
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello AI EDIT PDF'));
  expect(useViewStore.getState().tool).toBe('edit');
});

it('PDF edit ribbon undoes and redoes AI text changes', async () => {
  await setup();
  const view = renderSvelte(EditTab, {});
  expect(view.getByTestId('edit-undo')).toBeEnabled();
  fireEvent.click(view.getByTestId('edit-undo'));
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello GladOffice PDF'));
  await act(() => attachToCurrentDocument());
  flushSync();
  expect(view.getByTestId('edit-undo')).toBeDisabled();
  expect(view.getByTestId('edit-redo')).toBeEnabled();
  fireEvent.click(view.getByTestId('edit-redo'));
  flushSync();
  await waitFor(() => expect(text()).toContain('Hello AI EDIT PDF'));
  await act(() => attachToCurrentDocument());
  flushSync();
  expect(view.getByTestId('edit-undo')).toBeEnabled();
  expect(view.getByTestId('edit-redo')).toBeDisabled();
  expect(useViewStore.getState().tool).toBe('edit');
});

it('PDF manual text after Undo discards the previous document redo branch', async () => {
  await setup();
  expect(await surface.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  await attachToCurrentDocument();
  const view = render(
    <Tooltip.Provider>
      <SvelteFeature component={EditTab} props={{}} />
      <KeyboardBindings />
    </Tooltip.Provider>,
  );
  const target = readPage(editorStore, 0).runs.find((run) => run.text.includes('One True'))!;
  act(() =>
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: target.id,
        nextText: 'Hello NEW BRANCH PDF',
      }),
    ),
  );
  flushSync();
  expect(view.getByTestId('edit-redo')).toBeDisabled();
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
  flushSync();
  await act(async () => {
    await Promise.resolve();
  });
  flushSync();
  expect(text()).toContain('Hello NEW BRANCH PDF');
});

afterEach(cleanupSvelte);
