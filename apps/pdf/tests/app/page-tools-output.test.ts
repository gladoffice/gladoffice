// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { numberedPages } from '../engine/helpers/page-tools';
import { pageActions } from '@/app/document/pageActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useUiStore } from '@/app/stores/uiStore';
import { setPlatform, type OpenedFile } from '@/platform';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractDocumentText } from '@/engine/pdfium/text';
import { attachToCurrentDocument, editorStore } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { currentDocumentBytes } from '@/app/editor/editorSession';

const openNew = vi.fn<(file: OpenedFile) => boolean>(() => true);
const host = { openNew, openFiles: async () => [], saveAs: vi.fn(), openExternal: async () => {} };
beforeEach(() => {
  vi.clearAllMocks();
  setPlatform(host);
});
afterEach(() => {
  useDocumentStore.getState().close();
  useUiStore.getState().setBusy(null);
});

it('PDF N-up opens a generated result while retaining the edited source document', async () => {
  const bytes = await numberedPages(3);
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  await attachToCurrentDocument();
  const run = readPage(editorStore, 0).runs[0]!;
  editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Edited' }));
  const source = useDocumentStore.getState().doc;
  expect(await pageActions.nup({ perSheet: 2, direction: 'horizontal', separator: true })).toBe(
    true,
  );
  expect(openNew).toHaveBeenCalledTimes(1);
  const file = openNew.mock.calls[0]![0];
  expect(file.name).toBe('source-nup.pdf');
  const result = await PdfDocument.open(file.bytes);
  try {
    expect(result.pageCount).toBe(2);
    expect(extractDocumentText(result).join(' ')).toContain('Edited');
  } finally {
    result.dispose();
  }
  expect(useDocumentStore.getState().doc).toBe(source);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(useHistoryStore.getState().past).toEqual([]);
  expect(host.saveAs).not.toHaveBeenCalled();
});

it.each(['cancel', 'permission', 'document', 'host'] as const)(
  'PDF page tools cancel stale document work and recheck live permissions before committing or opening output (%s)',
  async (kind) => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await numberedPages(3) });
    const source = useDocumentStore.getState().doc!;
    const abort = new AbortController();
    let allowed = true;
    const operation = pageActions.nup(
      { perSheet: 2, direction: 'vertical', separator: false },
      { document: source, signal: abort.signal, canApply: () => allowed },
    );
    if (kind === 'cancel') abort.abort();
    if (kind === 'permission') allowed = false;
    if (kind === 'document') useDocumentStore.getState().close();
    if (kind === 'host') setPlatform({ ...host, openNew: vi.fn(() => true) });
    expect(await operation).toBe(false);
    expect(openNew).not.toHaveBeenCalled();
    expect(useHistoryStore.getState().past).toEqual([]);
    expect(host.saveAs).not.toHaveBeenCalled();
  },
);

it('PDF N-up does not export a download when the host cannot open generated documents', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(2) });
  setPlatform({ ...host, openNew: undefined });
  expect(await pageActions.nup({ perSheet: 2, direction: 'horizontal', separator: false })).toBe(
    false,
  );
  expect(host.saveAs).not.toHaveBeenCalled();
  expect(useDocumentStore.getState().dirty).toBe(false);
});

it('PDF generated page tools remain cancellable through the busy overlay', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await numberedPages(8) });
  const operation = pageActions.nup({ perSheet: 2, direction: 'horizontal', separator: false });
  expect(useUiStore.getState().busyCancel).toBeTypeOf('function');
  useUiStore.getState().busyCancel!();
  expect(await operation).toBe(false);
  expect(openNew).not.toHaveBeenCalled();
  expect(useUiStore.getState().busyCancel).toBeNull();
});

it('PDF grid split opens its result while retaining the edited source document', async () => {
  const bytes = await numberedPages(2);
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  const source = useDocumentStore.getState().doc;
  expect(await pageActions.splitGrid(4)).toBe(true);
  expect(openNew).toHaveBeenCalledTimes(1);
  const file = openNew.mock.calls[0]![0];
  expect(file.name).toBe('source-grid.pdf');
  const result = await PdfDocument.open(file.bytes);
  try {
    expect(result.pageCount).toBe(8);
  } finally {
    result.dispose();
  }
  expect(useDocumentStore.getState().doc).toBe(source);
  expect(useDocumentStore.getState().file!.bytes).toBe(bytes);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toEqual([]);
  expect(host.saveAs).not.toHaveBeenCalled();
});

it.each(['nup', 'grid'] as const)(
  'PDF generated page tools retain source history and flush pending text into both output modes (%s)',
  async (mode) => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await numberedPages(2) });
    expect(await pageActions.rotate([0], 1)).toBe(true);
    await attachToCurrentDocument();
    const run = readPage(editorStore, 0).runs[0]!;
    editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Edited' }));
    const source = useDocumentStore.getState().doc;
    const before = await currentDocumentBytes();
    const history = [...useHistoryStore.getState().past];
    expect(history).toHaveLength(1);
    const success =
      mode === 'nup'
        ? await pageActions.nup({ perSheet: 2, direction: 'vertical', separator: false })
        : await pageActions.splitGrid(4);
    expect(success).toBe(true);
    expect(openNew).toHaveBeenCalledTimes(1);
    const result = await PdfDocument.open(openNew.mock.calls[0]![0].bytes);
    try {
      expect(extractDocumentText(result).join(' ')).toContain('Edited');
      expect(result.pageCount).toBe(mode === 'nup' ? 1 : 8);
    } finally {
      result.dispose();
    }
    expect(useDocumentStore.getState().doc).toBe(source);
    expect(useDocumentStore.getState().dirty).toBe(true);
    expect(await currentDocumentBytes()).toEqual(before);
    expect(useHistoryStore.getState().past).toEqual(history);
    expect(host.saveAs).not.toHaveBeenCalled();
  },
);
