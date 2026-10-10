// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { Platform } from '@gladoffice/platform';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import {
  pdfMutationGate,
  reservePdfOutputMutations,
  releasePdfOutputReservation,
} from '@/app/document/mutation-reservation';
import { MutationReservedError } from '@/engine/mutation-reservation';
import { pageActions } from '@/app/document/pageActions';
import {
  runDocumentOp,
  runBytesOp,
  undoDocumentOp,
  redoDocumentOp,
} from '@/app/document/runDocumentOp';
import {
  editorStore,
  enterEditMode,
  currentDocumentBytes,
  withTextFonts,
} from '@/app/editor/editorSession';
import { setCjkFontSource, setFallbackFontSource } from '@/engine/text/config';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { readPage, readAllPages, attachEditor, openForEditing } from '@/engine/text/session';
import { rotatePages } from '@/engine/pdfium/pages';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { gladofficePlatform } from '@/web/platform';

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
async function open() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await makeFixture('two-pages') });
}
async function reserve() {
  const result = await reservePdfOutputMutations();
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.message);
  return result.value;
}
afterEach(() => {
  releasePdfOutputReservation();
  useViewStore.getState().setTool('hand');
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('blocks every document/history mutation, script toggle, native page op and serialization while held', async () => {
  await open();
  await pageActions.rotate([0], 1);
  const before = useDocumentStore.getState();
  const history = useHistoryStore.getState();
  const held = await reserve();
  for (const action of [
    () => before.close(),
    () => before.bump(),
    () => before.bump(0),
    () => before.markPageChanged(0),
    () => before.refreshPages(),
    () => before.setDirty(false),
    () => before.setFile(null),
    () => before.setFormScripts(true),
    () => history.push('unwanted', before.file!.bytes),
    () => history.clear(),
    () => history.popUndo(before.file!.bytes),
    () => history.popRedo(before.file!.bytes),
  ])
    expect(action).toThrow(MutationReservedError);
  await expect(
    before.openBytes({ name: 'replacement.pdf', bytes: before.file!.bytes }),
  ).rejects.toThrow(MutationReservedError);
  await expect(before.replaceBytes(before.file!.bytes)).rejects.toThrow(MutationReservedError);
  await expect(pageActions.rotate([0], 1)).rejects.toThrow(MutationReservedError);
  await expect(undoDocumentOp()).rejects.toThrow(MutationReservedError);
  await expect(redoDocumentOp()).rejects.toThrow(MutationReservedError);
  await expect(currentDocumentBytes()).rejects.toThrow(MutationReservedError);
  expect(useDocumentStore.getState()).toBe(before);
  expect(useHistoryStore.getState()).toBe(history);
  expect(before.doc!.isDisposed).toBe(false);
  held.release();
  held.release();
  expect(await undoDocumentOp()).toBe(true);
  const reopened = await PdfDocument.open((await currentDocumentBytes())!);
  expect(reopened.pageInfo(0).rotation).toBe(0);
  reopened.dispose();
});

it('rejects reservation throughout awaited source mutation and bytes transform, then permits it', async () => {
  await open();
  for (const kind of ['document', 'bytes']) {
    const entered = deferred();
    const finish = deferred();
    const operation =
      kind === 'document'
        ? runDocumentOp('staged', async (doc) => {
            entered.resolve();
            await finish.promise;
            rotatePages(doc, [0], 1);
          })
        : runBytesOp('staged bytes', async (bytes) => {
            entered.resolve();
            await finish.promise;
            return bytes;
          });
    await entered.promise;
    expect(await reservePdfOutputMutations()).toMatchObject({ ok: false, code: 'conflict' });
    finish.resolve();
    expect(await operation).toBe(true);
    (await reserve()).release();
  }
  const reopened = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  expect(reopened.pageInfo(0).rotation).toBe(1);
  reopened.dispose();
});

it('rejects reservation during pending open/replace and synchronous commit subscribers', async () => {
  await open();
  const bytes = useDocumentStore.getState().file!.bytes;
  const original = PdfDocument.open.bind(PdfDocument);
  for (const kind of ['open', 'replace']) {
    const finish = deferred();
    const spy = vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
      await finish.promise;
      return original(...args);
    });
    const pending =
      kind === 'open'
        ? useDocumentStore.getState().openBytes({ name: 'pending.pdf', bytes })
        : useDocumentStore.getState().replaceBytes(bytes);
    expect(await reservePdfOutputMutations()).toMatchObject({ ok: false, code: 'conflict' });
    finish.resolve();
    await pending;
    spy.mockRestore();
  }
  const attempts: Promise<unknown>[] = [];
  const stopDoc = useDocumentStore.subscribe(() => {
    attempts.push(reservePdfOutputMutations());
  });
  const stopHistory = useHistoryStore.subscribe(() => {
    attempts.push(reservePdfOutputMutations());
  });
  expect(await pageActions.rotate([0], 1)).toBe(true);
  stopDoc();
  stopHistory();
  expect(attempts.length).toBeGreaterThan(2);
  for (const attempt of attempts)
    expect(await attempt).toMatchObject({ ok: false, code: 'conflict' });
  (await reserve()).release();
});

it('gates live native edits/history while isolated staging remains usable and saved bytes stay exact', async () => {
  const bytes = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
  await useDocumentStore.getState().openBytes({ name: 'text.pdf', bytes });
  await enterEditMode();
  const page = readPage(editorStore, 0);
  const fox = page.runs.find((r) => r.text.includes('quick brown fox'))!;
  const command = new EditTextCommand({
    pageIndex: 0,
    runId: fox.id,
    nextText: fox.text.replace('dog', 'cat'),
  });
  editorStore.dispatch(command);
  const before = (await currentDocumentBytes())!;
  const dirty = useDocumentStore.getState().dirty;
  const history = editorStore.history.size();
  const held = await reserve();
  for (const action of [
    () => editorStore.dispatch(command),
    () => editorStore.undo(),
    () => editorStore.redo(),
    () => editorStore.resetAll(),
    () => editorStore.clearDocument(),
    () => editorStore.dispose(),
    () => editorStore.setGroupingMode('line'),
    () => editorStore.markSaved(),
    () => editorStore.history.clear(),
    () => editorStore.history.undo(editorStore.document!),
    () => readPage(editorStore, 0),
    () => readAllPages(editorStore),
    () => withTextFonts('abc', () => editorStore.dispatch(command)),
  ])
    expect(action).toThrow(MutationReservedError);
  await expect(attachEditor(useDocumentStore.getState().doc!, bytes, editorStore)).rejects.toThrow(
    MutationReservedError,
  );
  expect(editorStore.history.size()).toEqual(history);
  expect(useDocumentStore.getState().dirty).toBe(dirty);
  const stage = await openForEditing(bytes);
  stage.store.dispose();
  stage.pdf.dispose();
  held.release();
  expect(await currentDocumentBytes()).toEqual(before);
  const reopened = await PdfDocument.open(before);
  expect(extractPageText(reopened, 0)).toContain('lazy cat');
  reopened.dispose();
  editorStore.undo();
  const undone = await PdfDocument.open((await currentDocumentBytes())!);
  expect(extractPageText(undone, 0)).toContain('lazy dog');
  undone.dispose();
});

it('holds export authority across shell delivery and blocks a new export without calling the host', async () => {
  await open();
  const finish = deferred<boolean>();
  const exportFile = vi.fn(() => finish.promise);
  const adapter = gladofficePlatform({} as Platform, { exportFile });
  const bytes = useDocumentStore.getState().file!.bytes;
  const exporting = adapter.saveAs('copy.pdf', bytes);
  expect(await reservePdfOutputMutations()).toMatchObject({ ok: false, code: 'conflict' });
  finish.resolve(true);
  expect(await exporting).toEqual({ ok: true, name: 'copy.pdf' });
  const held = await reserve();
  await expect(adapter.saveAs('blocked.pdf', bytes)).rejects.toThrow(MutationReservedError);
  expect(exportFile).toHaveBeenCalledTimes(1);
  held.release();
});

it('releases on failure, rejects absent sources, and permits authoritative disposal', async () => {
  expect(await reservePdfOutputMutations()).toMatchObject({ ok: false, code: 'conflict' });
  await open();
  expect(
    await runBytesOp('fails', async () => {
      throw new Error('deliberate failure');
    }),
  ).toBe(false);
  await reserve();
  releasePdfOutputReservation();
  expect(pdfMutationGate.reserved).toBe(false);
  useDocumentStore.getState().close();
  expect(useDocumentStore.getState().doc).toBeNull();
});

it('keeps pending font edits and serialization busy until saved native content is ready', async () => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  setCjkFontSource({ url: 'https://fonts.test/reservation-cjk.ttf' });
  const font = new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf'));
  const bytes = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
  await useDocumentStore.getState().openBytes({ name: 'fonts.pdf', bytes });
  await enterEditMode();
  const run = readPage(editorStore, 0).runs[0]!;
  const finish = deferred<Response>();
  const fetch = vi.fn(() => finish.promise);
  vi.stubGlobal('fetch', fetch);
  withTextFonts('中文测试', () =>
    editorStore.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: '中文测试' }),
    ),
  );
  const saving = currentDocumentBytes();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(await reservePdfOutputMutations()).toMatchObject({ ok: false, code: 'conflict' });
  finish.resolve(new Response(font.slice().buffer));
  const saved = await saving;
  (await reserve()).release();
  const reopened = await PdfDocument.open(saved!);
  expect(extractPageText(reopened, 0)).toContain('中文测试');
  reopened.dispose();
});

it('holds attachment authority across its awaited live editor load and releases after failure', async () => {
  await open();
  const original = editorStore.setDocument.bind(editorStore);
  for (const fail of [true, false]) {
    const entered = deferred();
    const finish = deferred();
    const spy = vi.spyOn(editorStore, 'setDocument').mockImplementationOnce(async (doc) => {
      entered.resolve();
      await finish.promise;
      if (fail) {
        doc.dispose();
        throw new Error('load interrupted');
      }
      await original(doc);
    });
    const loading = enterEditMode();
    await entered.promise;
    expect(await reservePdfOutputMutations()).toMatchObject({ ok: false, code: 'conflict' });
    finish.resolve();
    if (fail) await expect(loading).rejects.toThrow('load interrupted');
    else await loading;
    spy.mockRestore();
    (await reserve()).release();
  }
});
