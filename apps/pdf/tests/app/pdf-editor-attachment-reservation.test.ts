// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import * as engineSession from '@/engine/text/session';
import { EditorStore } from '@/engine/text/store/EditorStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  editorStore,
  isEditorAttached,
} from '@/app/editor/editorSession';
import { PdfDocument } from '@/engine/pdfium/document';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
afterEach(() => {
  useViewStore.getState().setTool('hand');
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});

it.each(['open', 'close'])(
  'stale load-time repairs cannot replace a source after %s during prepare',
  async (action) => {
    const first = await makeFixture('two-pages');
    const next = await makeFixture('blank');
    await useDocumentStore.getState().openBytes({ name: 'first.pdf', bytes: first });
    const repair = deferred<Uint8Array>();
    vi.spyOn(engineSession, 'prepareBytes').mockImplementationOnce(() => repair.promise);
    const loading = attachToCurrentDocument();
    if (action === 'open')
      await useDocumentStore.getState().openBytes({ name: 'next.pdf', bytes: next });
    else useDocumentStore.getState().close();
    const successor = useDocumentStore.getState();
    repair.resolve(first.slice());
    await loading;
    expect(useDocumentStore.getState() === successor).toBe(true);
    expect(editorStore.document).toBeNull();
    if (action === 'open') expect(successor.file!.bytes).toEqual(next);
  },
);

it('a successor attachment does not join or get cleared by an earlier source attachment', async () => {
  const first = await makeFixture('two-pages');
  const next = await makeFixture('blank');
  await useDocumentStore.getState().openBytes({ name: 'first.pdf', bytes: first });
  const repair = deferred<Uint8Array>();
  vi.spyOn(engineSession, 'prepareBytes').mockImplementationOnce(() => repair.promise);
  const old = attachToCurrentDocument();
  await useDocumentStore.getState().openBytes({ name: 'next.pdf', bytes: next });
  const fresh = attachToCurrentDocument();
  repair.resolve(first);
  await Promise.all([old, fresh]);
  expect(isEditorAttached()).toBe(true);
  expect(editorStore.document!.hostDocument).toBe(useDocumentStore.getState().doc);
  expect(editorStore.getState().pageCount).toBe(1);
  expect(useDocumentStore.getState().file!.name).toBe('next.pdf');
  expect(await currentDocumentBytes()).toEqual(next);
});

it('engine attachment rechecks the exact model after awaited adoption before reading or publishing old snapshots', async () => {
  const firstBytes = await makeFixture('two-pages');
  const nextBytes = await makeFixture('blank');
  const first = await PdfDocument.open(firstBytes);
  const next = await PdfDocument.open(nextBytes);
  const store = new EditorStore();
  const set = store.setDocument.bind(store);
  const entered = deferred<void>();
  const finish = deferred<void>();
  let readOld: ReturnType<typeof vi.spyOn> | undefined;
  vi.spyOn(store, 'setDocument').mockImplementationOnce(async (doc) => {
    await set(doc);
    readOld = vi.spyOn(doc, 'page');
    entered.resolve();
    await finish.promise;
  });
  const stale = engineSession.attachEditor(first, firstBytes, store);
  await entered.promise;
  const current = await engineSession.attachEditor(next, nextBytes, store);
  const before = store.getState();
  finish.resolve();
  expect(
    await stale.then(
      () => false,
      (error: unknown) => error instanceof Error && error.message.includes('superseded'),
    ),
  ).toBe(true);
  expect(readOld).not.toHaveBeenCalled();
  expect(store.document).toBe(current.doc);
  expect(store.getState()).toBe(before);
  expect(next.isDisposed).toBe(false);
  store.dispose();
  first.dispose();
  next.dispose();
});

it('a source opened during repair adoption is never overwritten or disposed by stale cleanup', async () => {
  const first = await makeFixture('two-pages');
  const next = await makeFixture('blank');
  await useDocumentStore.getState().openBytes({ name: 'first.pdf', bytes: first });
  vi.spyOn(engineSession, 'prepareBytes').mockResolvedValueOnce(first.slice());
  const nativeOpen = PdfDocument.open.bind(PdfDocument);
  const entered = deferred<void>();
  const finish = deferred<void>();
  vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
    entered.resolve();
    await finish.promise;
    return nativeOpen(...args);
  });
  const loading = attachToCurrentDocument();
  await entered.promise;
  await useDocumentStore.getState().openBytes({ name: 'next.pdf', bytes: next });
  const successor = useDocumentStore.getState();
  finish.resolve();
  await loading;
  expect(useDocumentStore.getState() === successor).toBe(true);
  expect(successor.doc!.isDisposed).toBe(false);
  expect(await currentDocumentBytes()).toEqual(next);
});

it('a subscriber replacing the model during snapshot publication cannot be overwritten by the old attachment result', async () => {
  const bytes = await makeFixture('blank');
  const first = await PdfDocument.open(bytes);
  const second = await PdfDocument.open(bytes);
  const store = new EditorStore();
  let successor: Promise<engineSession.EditSession> | undefined;
  const stop = store.subscribe((state) => {
    if (state.pages.length && store.document?.hostDocument === first && !successor)
      successor = engineSession.attachEditor(second, bytes, store);
  });
  const old = engineSession.attachEditor(first, bytes, store);
  expect(
    await old.then(
      () => false,
      (error: unknown) => error instanceof Error && error.message.includes('superseded'),
    ),
  ).toBe(true);
  const adopted = await successor!;
  expect(store.document === adopted.doc).toBe(true);
  expect(second.isDisposed).toBe(false);
  stop();
  store.dispose();
  first.dispose();
  second.dispose();
});
