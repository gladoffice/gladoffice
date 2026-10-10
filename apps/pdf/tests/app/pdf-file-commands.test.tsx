// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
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
afterEach(() => {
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
  };
  const container = document.body.appendChild(document.createElement('div'));
  handle = await act(() => mountEditor(container, context));
  return { context, openNew, save, container };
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

it('PDF New opens saveable blank bytes without replacing the dirty source', async () => {
  const { openNew, save } = await open();
  expect(await runDocumentOp('rotate', (doc) => rotatePages(doc, [0], 1))).toBe(true);
  const source = useDocumentStore.getState();
  const history = useHistoryStore.getState().past;
  const before = (await handle!.save()).bytes;
  const menu = render(<FileMenu />);
  fireEvent.click(menu.getByRole('button', { name: 'File' }));
  fireEvent.click(await menu.findByRole('menuitem', { name: /New blank PDF/ }));
  await waitFor(() => expect(openNew).toHaveBeenCalledTimes(1));
  const file = openNew.mock.calls[0]![0];
  expect(file).toMatchObject({ name: 'Untitled.pdf', mimeType: 'application/pdf' });
  expect(file.id).not.toBe((await handle!.save()).id);
  const blank = await PdfDocument.open(file.bytes);
  expect(blank.pageCount).toBe(1);
  expect(blank.pageInfo(0).rotation).toBe(0);
  blank.dispose();
  expect(useDocumentStore.getState().doc).toBe(source.doc);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(useHistoryStore.getState().past).toBe(history);
  expect((await handle!.save()).bytes).toEqual(before);
  expect(save).not.toHaveBeenCalled();
});

it.each(['document', 'dispose'] as const)(
  'PDF New refuses a changed document or disposed host after blank creation (%s)',
  async (change) => {
    const { openNew, save } = await open();
    const bytes = await creator.createBlankDocument();
    let resolve!: (value: Uint8Array) => void;
    vi.spyOn(creator, 'createBlankDocument').mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = useFileActions().newBlank();
    if (change === 'document') {
      await useDocumentStore.getState().openBytes({ name: 'other.pdf', bytes });
    } else {
      act(() => handle!.dispose());
      handle = undefined;
    }
    resolve(bytes);
    expect(await pending).toBe(false);
    expect(openNew).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  },
);

it('PDF delivered New shortcuts use the same document creation action', async () => {
  const { openNew } = await open();
  const event = new KeyboardEvent('keydown', {
    key: 'n',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await waitFor(() => expect(openNew).toHaveBeenCalledTimes(1));
  act(() => handle!.dispose());
  handle = undefined;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, cancelable: true }));
  await Promise.resolve();
  expect(openNew).toHaveBeenCalledTimes(1);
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

it('PDF repeated New requests share one pending blank creation', async () => {
  const { openNew } = await open();
  const bytes = await creator.createBlankDocument();
  let resolve!: (value: Uint8Array) => void;
  const create = vi.spyOn(creator, 'createBlankDocument').mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const first = useFileActions().newBlank();
  const second = useFileActions().newBlank();
  expect(first).toBe(second);
  resolve(bytes);
  expect(await first).toBe(true);
  expect(create).toHaveBeenCalledTimes(1);
  expect(openNew).toHaveBeenCalledTimes(1);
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
