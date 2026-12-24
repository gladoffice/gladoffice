// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import '../engine/helpers/pdfium';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import WelcomeScreen from '@/app/components/WelcomeScreen.svelte';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import { fileActions } from '@/app/hooks/fileActions';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { rotatePages } from '@/engine/pdfium/pages';
import { PdfDocument } from '@/engine/pdfium/document';
import * as creator from '@/engine/pdfium/create';
import { getPlatform } from '@/platform';
import { CJK_PREFERENCE_KEY, getCjkPreferences } from '@/app/preferences/cjk-region';
import { getCjkRegion, setCjkRegion } from '@/engine/text/config';

// Keep the real host, file controls, PDFium and document operations. The canvas
// renderer is unrelated to the file lifecycle and requires browser workers.
vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
let handle: PdfEditorHandle | undefined;
const cleanups: Array<() => void> = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0)) undo();
  await cleanupSvelte();
  flushSync(() => handle?.dispose());
  flushSync();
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
  handle = await mountEditor(container, context);
  return { context, openNew, save, container, newRequests };
}

it('PDF empty islands initialize editable blank documents', async () => {
  const { context } = await open();
  expect(documentStore.getState().doc).not.toBeNull();
  expect(documentStore.getState().pages).toHaveLength(1);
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
  const source = documentStore.getState();
  const history = historyStore.getState().past;
  const before = (await handle!.save()).bytes;
  const menu = renderSvelte(Ribbon, {});
  fireEvent.click(menu.getByRole('button', { name: 'File' }));
  flushSync();
  fireEvent.click(await menu.findByRole('menuitem', { name: /^New(?! from)/ }));
  flushSync();
  // The shell's own New route (as Home and Docs use): it names the tab and keeps it clean.
  await waitFor(() => expect(newRequests).toEqual(['pdf']));
  expect(openNew).not.toHaveBeenCalled();
  expect(documentStore.getState().doc).toBe(source.doc);
  expect(documentStore.getState().dirty).toBe(true);
  expect(historyStore.getState().past).toBe(history);
  expect((await handle!.save()).bytes).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});

it('PDF New refuses a disposed host', async () => {
  const { openNew, newRequests } = await open();
  const host = getPlatform();
  flushSync(() => handle!.dispose());
  flushSync();
  handle = undefined;
  expect(host.newDocument?.()).toBe(false);
  expect(await fileActions().newBlank()).toBe(false);
  expect(newRequests).toEqual([]);
  expect(openNew).not.toHaveBeenCalled();
});

it('PDF delivered New shortcuts use the same document creation action', async () => {
  const { newRequests } = await open();
  const event = new KeyboardEvent('keydown', {
    // the N place of a Russian layout
    key: 'т',
    code: 'KeyN',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await waitFor(() => expect(newRequests).toEqual(['pdf']));
  flushSync(() => handle!.dispose());
  flushSync();
  handle = undefined;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, cancelable: true }));
  await Promise.resolve();
  expect(newRequests).toEqual(['pdf']);
});

it('PDF generated-document capability refuses calls after its host is disposed', async () => {
  const { openNew } = await open();
  const host = getPlatform();
  const bytes = (await handle!.save()).bytes;
  flushSync(() => handle!.dispose());
  flushSync();
  handle = undefined;
  expect(host.openNew?.({ name: 'generated.pdf', bytes })).toBe(false);
  expect(openNew).not.toHaveBeenCalled();
});

it('PDF island CJK choices preserve source bytes and history across live language changes', async () => {
  localStorage.setItem(CJK_PREFERENCE_KEY, 'JP');
  await open();
  expect(getCjkRegion()).toBe('JP');
  const preferences = getCjkPreferences();
  const source = documentStore.getState().doc;
  const history = historyStore.getState().past;
  const saved = await handle!.save();
  await handle!.setLang('zh-TW');
  flushSync();
  expect(getCjkRegion()).toBe('JP');
  preferences.set('SC');
  expect(getCjkRegion()).toBe('SC');
  expect(documentStore.getState().doc).toBe(source);
  expect(documentStore.getState().dirty).toBe(false);
  expect(historyStore.getState().past).toBe(history);
  expect((await handle!.save()).bytes).toEqual(saved.bytes);
  flushSync(() => handle!.dispose());
  flushSync();
  handle = undefined;
  expect(preferences.set('TC')).toBe(false);
  expect(getCjkRegion()).toBe('SC');
});

it('PDF welcome actions ask the host to create and open documents', async () => {
  const { newRequests } = await open();
  flushSync(() => documentStore.getState().close());
  flushSync();
  const onOpen = vi.fn();
  window.addEventListener('gladoffice-open-request', onOpen);
  cleanups.push(() => window.removeEventListener('gladoffice-open-request', onOpen));
  const view = renderSvelte(WelcomeScreen, {});
  fireEvent.click(view.getByTestId('welcome-new'));
  flushSync();
  expect(newRequests).toEqual(['pdf']);
  fireEvent.click(view.getByTestId('welcome-open'));
  flushSync();
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(documentStore.getState().doc).toBeNull();
});
