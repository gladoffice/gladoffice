// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import WelcomeScreen from '@/app/components/WelcomeScreen.svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { FileMenu } from '@/app/components/ribbon/FileMenu';
import { useFileActions } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { rotatePages } from '@/engine/pdfium/pages';
import { PdfDocument } from '@/engine/pdfium/document';
import * as creator from '@/engine/pdfium/create';
import { getPlatform } from '@/platform';
import { CJK_PREFERENCE_KEY, getCjkPreferences } from '@/app/preferences/cjk-region';
import { getCjkRegion, setCjkRegion } from '@/engine/text/config';

// Keep the real host, file controls, PDFium and document operations. The canvas
// renderer is unrelated to the file lifecycle and requires browser workers.
vi.mock('@/app/App', () => ({ App: () => null }));
let handle: PdfEditorHandle | undefined;
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const undo of cleanups.splice(0)) undo();
  cleanup();
  act(() => handle?.dispose());
  handle = undefined;
  vi.restoreAllMocks();
  localStorage.clear();
  setCjkRegion('SC');
  document.body.replaceChildren();
});

async function open() {
  const openNew = vi.fn<(file: OfficeFile) => void>();
  const save = vi.fn();
  const context: EditorContext = {
    platform: { files: { save } } as unknown as EditorContext['platform'],
    lang: 'en',
    openNew,
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
  };
  const newRequests: unknown[] = [];
  const onNewRequest = (event: Event) =>
    newRequests.push((event as CustomEvent<{ kind?: string }>).detail?.kind);
  window.addEventListener('gladoffice-new-request', onNewRequest);
  cleanups.push(() => window.removeEventListener('gladoffice-new-request', onNewRequest));
  const container = document.body.appendChild(document.createElement('div'));
  handle = await act(() => mountEditor(container, context));
  return { context, openNew, save, container, newRequests };
}

it('PDF empty islands initialize editable blank documents', async () => {
  const { context } = await open();
  expect(useDocumentStore.getState().doc).not.toBeNull();
  expect(useDocumentStore.getState().pages).toHaveLength(1);
  const saved = await handle!.save();
  const reopened = await PdfDocument.open(saved.bytes);
  expect(reopened.pageCount).toBe(1);
  expect(reopened.pageInfo(0).width).toBeCloseTo(creator.A4.width, 2);
  expect(context.onDirty).not.toHaveBeenCalled();
  reopened.dispose();
});

it('PDF New asks the shell for a new document without replacing the dirty source', async () => {
  const { openNew, save, newRequests } = await open();
  expect(await runDocumentOp('rotate', (doc) => rotatePages(doc, [0], 1))).toBe(true);
  const source = useDocumentStore.getState();
  const history = useHistoryStore.getState().past;
  const before = (await handle!.save()).bytes;
  const menu = render(<FileMenu />);
  fireEvent.click(menu.getByRole('button', { name: 'File' }));
  fireEvent.click(await menu.findByRole('menuitem', { name: /New blank PDF/ }));
  // The shell's own New route (as Home and Docs use): it names the tab and keeps it clean.
  await waitFor(() => expect(newRequests).toEqual(['pdf']));
  expect(openNew).not.toHaveBeenCalled();
  expect(useDocumentStore.getState().doc).toBe(source.doc);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(useHistoryStore.getState().past).toBe(history);
  expect((await handle!.save()).bytes).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});

it('PDF New refuses a disposed host', async () => {
  const { openNew, newRequests } = await open();
  const host = getPlatform();
  act(() => handle!.dispose());
  handle = undefined;
  expect(host.newDocument?.()).toBe(false);
  expect(await useFileActions().newBlank()).toBe(false);
  expect(newRequests).toEqual([]);
  expect(openNew).not.toHaveBeenCalled();
});

it('PDF delivered New shortcuts use the same document creation action', async () => {
  const { newRequests } = await open();
  const event = new KeyboardEvent('keydown', {
    key: 'n',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await waitFor(() => expect(newRequests).toEqual(['pdf']));
  act(() => handle!.dispose());
  handle = undefined;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, cancelable: true }));
  await Promise.resolve();
  expect(newRequests).toEqual(['pdf']);
});

it('PDF generated-document capability refuses calls after its host is disposed', async () => {
  const { openNew } = await open();
  const host = getPlatform();
  const bytes = (await handle!.save()).bytes;
  act(() => handle!.dispose());
  handle = undefined;
  expect(host.openNew?.({ name: 'generated.pdf', bytes })).toBe(false);
  expect(openNew).not.toHaveBeenCalled();
});

it('PDF island CJK choices preserve source bytes and history across live language changes', async () => {
  localStorage.setItem(CJK_PREFERENCE_KEY, 'JP');
  await open();
  expect(getCjkRegion()).toBe('JP');
  const preferences = getCjkPreferences();
  const source = useDocumentStore.getState().doc;
  const history = useHistoryStore.getState().past;
  const saved = await handle!.save();
  await act(() => handle!.setLang('zh-TW'));
  expect(getCjkRegion()).toBe('JP');
  preferences.set('SC');
  expect(getCjkRegion()).toBe('SC');
  expect(useDocumentStore.getState().doc).toBe(source);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toBe(history);
  expect((await handle!.save()).bytes).toEqual(saved.bytes);
  act(() => handle!.dispose());
  handle = undefined;
  expect(preferences.set('TC')).toBe(false);
  expect(getCjkRegion()).toBe('SC');
});

it('PDF welcome actions ask the host to create and open documents', async () => {
  const { newRequests } = await open();
  act(() => useDocumentStore.getState().close());
  const onOpen = vi.fn();
  window.addEventListener('gladoffice-open-request', onOpen);
  cleanups.push(() => window.removeEventListener('gladoffice-open-request', onOpen));
  const view = render(<SvelteFeature component={WelcomeScreen} props={{}} />);
  fireEvent.click(view.getByTestId('welcome-new'));
  expect(newRequests).toEqual(['pdf']);
  fireEvent.click(view.getByTestId('welcome-open'));
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(useDocumentStore.getState().doc).toBeNull();
});
