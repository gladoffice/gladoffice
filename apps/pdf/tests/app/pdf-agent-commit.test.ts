// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { pageActions } from '@/app/document/pageActions';
import { DocumentOpCommittedError } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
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
  documentStore.getState().close();
});

it('PDF commit acknowledgement sees exact adopted bytes, history and dirty state once', async () => {
  const before = await makeFixture('two-pages');
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes: before });
  const onCommitted = vi.fn((commit) => {
    expect(documentStore.getState().doc).toBe(commit.document);
    expect(documentStore.getState().file!.bytes).toBe(commit.after);
    expect(historyStore.getState().past).toEqual([{ label: 'rotate: page 1', bytes: before }]);
    expect(documentStore.getState().dirty).toBe(true);
  });
  expect(await pageActions.rotate([0], 1, { onCommitted })).toBe(true);
  expect(onCommitted).toHaveBeenCalledTimes(1);
});

it('PDF failed acknowledgement throws a committed outcome without rolling back or retrying', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
  const onCommitted = vi.fn(() => {
    throw new Error('private-sentinel');
  });
  await expect(pageActions.rotate([0], 1, { onCommitted })).rejects.toBeInstanceOf(
    DocumentOpCommittedError,
  );
  expect(onCommitted).toHaveBeenCalledTimes(1);
  expect(documentStore.getState().pages[0]!.rotation).toBe(1);
  expect(documentStore.getState().dirty).toBe(true);
  expect(historyStore.getState().past).toHaveLength(1);
});

it.each(['new-open', 'close', 'page-revision'] as const)(
  'PDF pending commit never acknowledges a superseded source (%s)',
  async (reason) => {
    await documentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
    const captured = documentStore.getState();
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
      canApply: () => documentStore.getState().pageRevisions === captured.pageRevisions,
    });
    await ready.promise;
    if (reason === 'new-open')
      await documentStore
        .getState()
        .openBytes({ name: 'replacement.pdf', bytes: await makeFixture('text') });
    if (reason === 'close') documentStore.getState().close();
    if (reason === 'page-revision') documentStore.getState().bump(1);
    const expected = documentStore.getState();
    resume.resolve();
    expect(await operation).toBe(false);
    expect(onCommitted).not.toHaveBeenCalled();
    expect(documentStore.getState().file).toBe(expected.file);
    expect(historyStore.getState().past).toHaveLength(0);
  },
);

it.each(['close', 'new-open'] as const)(
  'PDF synchronous adoption subscribers cannot contaminate another source history (%s)',
  async (reason) => {
    await documentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
    const replacement = await makeFixture('text');
    const source = documentStore.getState().doc;
    let pending: Promise<boolean> | undefined;
    let replaced = false;
    const unsubscribe = documentStore.subscribe((state) => {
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
      expect(historyStore.getState().past).toHaveLength(0);
      expect(documentStore.getState().dirty).toBe(false);
      expect(documentStore.getState().file?.bytes ?? null).toEqual(
        reason === 'close' ? null : replacement,
      );
    } finally {
      unsubscribe();
    }
  },
);
