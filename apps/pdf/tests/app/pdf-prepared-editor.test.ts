// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import * as engineSession from '@/engine/text/session';
import { setCjkFontSource, setFallbackFontSource } from '@/engine/text/config';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { rotatePages } from '@/engine/pdfium/pages';
import { MutationReservedError } from '@/engine/mutation-reservation';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useViewStore } from '@/app/stores/viewStore';
import {
  currentDocumentBytes,
  withTextFonts,
  editorStore,
  enterEditMode,
  isEditorAttached,
} from '@/app/editor/editorSession';
import { pdfMutationGate, releasePdfOutputReservation } from '@/app/document/mutation-reservation';
import {
  prepareReservedDocumentOp,
  PreparedDocumentConflict,
} from '@/app/document/prepared-document-operation';
import { makeFixture } from '../engine/helpers/fixtures';

const original = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const stops: (() => void)[] = [];
afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  releasePdfOutputReservation();
  useViewStore.getState().setTool('hand');
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function openEdited() {
  await useDocumentStore.getState().openBytes({ name: 'edited.pdf', bytes: original });
  await enterEditMode();
  const run = engineSession
    .readPage(editorStore, 0)
    .runs.find((entry) => entry.text.includes('quick brown fox'))!;
  editorStore.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: run.text.replace('dog', 'cat') }),
  );
}
async function rotate(before: Uint8Array) {
  const stage = await PdfDocument.open(before);
  try {
    rotatePages(stage, [0], 1);
    return stage.save();
  } finally {
    stage.dispose();
  }
}

it('privileged detach preserves saved manual text, byte history and a continuously dirty source through reattachment', async () => {
  await openEdited();
  const oldModel = editorStore.document!;
  const operation = await prepareReservedDocumentOp('reserved operation', rotate, () => {});
  const dirty: boolean[] = [];
  stops.push(useDocumentStore.subscribe((state) => dirty.push(state.dirty)));
  let reentrant = 0;
  const observations: boolean[] = [];
  stops.push(
    editorStore.subscribe(() => {
      reentrant++;
      let blocked = false;
      try {
        editorStore.undo();
      } catch (error) {
        blocked = error instanceof MutationReservedError;
      }
      observations.push(operation.decision() !== null && pdfMutationGate.reserved && blocked);
      throw new Error('listener failed');
    }),
  );
  const decision = operation.commit();
  expect(editorStore.document).toBeNull();
  expect(reentrant).toBeGreaterThan(0);
  expect(observations.every(Boolean)).toBe(true);
  stops.splice(1).forEach((stop) => stop());
  expect(pdfMutationGate.reserved).toBe(true);
  expect(useHistoryStore.getState().past.at(-1)?.label).toBe('reserved operation');
  operation.release();
  await operation.afterRelease();
  expect(isEditorAttached()).toBe(true);
  expect(editorStore.document === oldModel).toBe(false);
  expect(editorStore.getState().dirty).toBe(true);
  expect(dirty.every(Boolean)).toBe(true);
  const reopened = await PdfDocument.open((await currentDocumentBytes())!);
  expect(extractPageText(reopened, 0)).toContain('lazy cat');
  expect(reopened.pageInfo(0).rotation).toBe(1);
  reopened.dispose();
  const current = editorStore.document;
  expect(operation.commit()).toBe(decision);
  await operation.afterRelease();
  expect(editorStore.document === current).toBe(true);
});

it('invalid or stale native detach tokens leave both captured model and its command history untouched', async () => {
  await openEdited();
  const captured = editorStore.document!;
  const before = editorStore.getState();
  const history = editorStore.history.size();
  const fake = { release() {} };
  expect(() => editorStore.detachReserved(captured, fake)).toThrow(MutationReservedError);
  expect(() => editorStore.history.clearReserved(fake)).toThrow(MutationReservedError);
  const token = pdfMutationGate.reserve()!;
  token.release();
  expect(() => editorStore.detachReserved(captured, token)).toThrow(MutationReservedError);
  expect(editorStore.document === captured).toBe(true);
  expect(editorStore.getState() === before).toBe(true);
  expect(editorStore.history.size()).toEqual(history);
});

it('reattachment failure remains retryable after adoption without rerunning the inverse', async () => {
  await openEdited();
  const transform = vi.fn(rotate);
  const operation = await prepareReservedDocumentOp('retry attachment', transform, () => {});
  const decision = operation.commit();
  operation.release();
  vi.spyOn(editorStore, 'setDocument').mockRejectedValueOnce(new Error('reattach failed'));
  await expect(operation.afterRelease()).rejects.toThrow('reattach failed');
  expect(operation.decision()).toBe(decision);
  expect(pdfMutationGate.reserved).toBe(false);
  await operation.afterRelease();
  expect(isEditorAttached()).toBe(true);
  expect(transform).toHaveBeenCalledOnce();
  expect(useDocumentStore.getState().dirty).toBe(true);
});

it('source replacement during post-release reattach rejects it without disposing or changing the successor', async () => {
  await openEdited();
  const operation = await prepareReservedDocumentOp('source change', rotate, () => {});
  const decision = operation.commit();
  operation.release();
  let resume!: (bytes: Uint8Array) => void;
  vi.spyOn(engineSession, 'prepareBytes').mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resume = resolve;
      }),
  );
  const pending = operation.afterRelease();
  const adoptedBytes = useDocumentStore.getState().file!.bytes;
  const next = await makeFixture('blank');
  useViewStore.getState().setTool('hand');
  await useDocumentStore.getState().openBytes({ name: 'successor.pdf', bytes: next });
  const successor = useDocumentStore.getState();
  resume(adoptedBytes);
  await expect(pending).rejects.toThrow(PreparedDocumentConflict);
  expect(useDocumentStore.getState() === successor).toBe(true);
  expect(successor.doc!.isDisposed).toBe(false);
  expect(operation.decision()).toBe(decision);
  expect(await currentDocumentBytes()).toEqual(next);
});

it('an already-active save lease rejects exclusive staged acquisition without discarding live model history', async () => {
  await openEdited();
  const captured = editorStore.document;
  const history = editorStore.history.size();
  const save = pdfMutationGate.enter();
  try {
    await expect(prepareReservedDocumentOp('busy save', rotate, () => {})).rejects.toThrow(
      PreparedDocumentConflict,
    );
  } finally {
    save.release();
  }
  expect(editorStore.document === captured).toBe(true);
  expect(editorStore.history.size()).toEqual(history);
  expect(pdfMutationGate.reserved).toBe(false);
});

it('pending font edits settle without being overwritten by a stale prepared inverse', async () => {
  await openEdited();
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  setCjkFontSource({ url: 'https://fonts.test/prepared-cjk.ttf' });
  const font = new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf'));
  const run = engineSession.readPage(editorStore, 0).runs[0]!;
  let finish!: (response: Response) => void;
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetch);
  withTextFonts('中文测试', () =>
    editorStore.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: '中文测试' }),
    ),
  );
  const transform = vi.fn(rotate);
  const pending = prepareReservedDocumentOp('stale font edit', transform, () => {});
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  expect(pdfMutationGate.reserve()).toBeNull();
  finish(new Response(font.slice().buffer));
  await expect(pending).rejects.toThrow(PreparedDocumentConflict);
  expect(transform).not.toHaveBeenCalled();
  expect(pdfMutationGate.reserved).toBe(false);
  const saved = await PdfDocument.open((await currentDocumentBytes())!);
  expect(extractPageText(saved, 0)).toContain('中文测试');
  expect(saved.pageInfo(0).rotation).toBe(0);
  saved.dispose();
});
