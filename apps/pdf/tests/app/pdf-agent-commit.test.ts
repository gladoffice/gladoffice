// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { pageActions } from '@/app/document/pageActions';
import { DocumentOpCommittedError } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
afterEach(() => {
  vi.restoreAllMocks();
  useDocumentStore.getState().close();
});

it('PDF commit acknowledgement sees exact adopted bytes, history and dirty state once', async () => {
  const before = await makeFixture('two-pages');
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes: before });
  const onCommitted = vi.fn((commit) => {
    expect(useDocumentStore.getState().doc).toBe(commit.document);
    expect(useDocumentStore.getState().file!.bytes).toBe(commit.after);
    expect(useHistoryStore.getState().past).toEqual([{ label: 'rotate', bytes: before }]);
    expect(useDocumentStore.getState().dirty).toBe(true);
  });
  expect(await pageActions.rotate([0], 1, { onCommitted })).toBe(true);
  expect(onCommitted).toHaveBeenCalledTimes(1);
});

it('PDF failed acknowledgement throws a committed outcome without rolling back or retrying', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
  const onCommitted = vi.fn(() => {
    throw new Error('private-sentinel');
  });
  await expect(pageActions.rotate([0], 1, { onCommitted })).rejects.toBeInstanceOf(
    DocumentOpCommittedError,
  );
  expect(onCommitted).toHaveBeenCalledTimes(1);
  expect(useDocumentStore.getState().pages[0]!.rotation).toBe(1);
  expect(useDocumentStore.getState().dirty).toBe(true);
  expect(useHistoryStore.getState().past).toHaveLength(1);
});

it.each(['new-open', 'close', 'page-revision'] as const)(
  'PDF pending commit never acknowledges a superseded source (%s)',
  async (reason) => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
    const captured = useDocumentStore.getState();
    const ready = deferred();
    const resume = deferred();
    const open = PdfDocument.open;
    let calls = 0;
    vi.spyOn(PdfDocument, 'open').mockImplementation(async (...args) => {
      const doc = await open(...args);
      if (++calls === 2) {
        ready.resolve();
        await resume.promise;
      }
      return doc;
    });
    const onCommitted = vi.fn();
    const operation = pageActions.rotate([0], 1, {
      onCommitted,
      canApply: () => useDocumentStore.getState().pageRevisions === captured.pageRevisions,
    });
    await ready.promise;
    if (reason === 'new-open')
      await useDocumentStore
        .getState()
        .openBytes({ name: 'replacement.pdf', bytes: await makeFixture('text') });
    if (reason === 'close') useDocumentStore.getState().close();
    if (reason === 'page-revision') useDocumentStore.getState().bump(1);
    const expected = useDocumentStore.getState();
    resume.resolve();
    expect(await operation).toBe(false);
    expect(onCommitted).not.toHaveBeenCalled();
    expect(useDocumentStore.getState().file).toBe(expected.file);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  },
);

it.each(['close', 'new-open'] as const)(
  'PDF synchronous adoption subscribers cannot contaminate another source history (%s)',
  async (reason) => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
    const replacement = await makeFixture('text');
    const source = useDocumentStore.getState().doc;
    let pending: Promise<void> | undefined;
    let replaced = false;
    const unsubscribe = useDocumentStore.subscribe((state) => {
      if (!replaced && state.doc && state.doc !== source) {
        replaced = true;
        if (reason === 'close') state.close();
        else pending = state.openBytes({ name: 'replacement.pdf', bytes: replacement });
      }
    });
    const onCommitted = vi.fn();
    try {
      await expect(pageActions.rotate([0], 1, { onCommitted })).rejects.toBeInstanceOf(
        DocumentOpCommittedError,
      );
      await pending;
      expect(onCommitted).not.toHaveBeenCalled();
      expect(useHistoryStore.getState().past).toHaveLength(0);
      expect(useDocumentStore.getState().dirty).toBe(false);
      expect(useDocumentStore.getState().file?.bytes ?? null).toEqual(
        reason === 'close' ? null : replacement,
      );
    } finally {
      unsubscribe();
    }
  },
);
