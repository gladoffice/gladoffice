// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { decorationActions } from '@/app/document/decoration-actions';
import { redoDocumentOp, runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import {
  createRectObject,
  createTextObjects,
  generateContent,
  insertObject,
} from '@/engine/pdfium/objects';
import { extractPageText } from '@/engine/pdfium/text';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  editorStore,
} from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';

const style = { font: 'Helvetica' as const, size: 20, color: { r: 0, g: 0, b: 0, a: 255 } };
const watermark = {
  kind: 'text' as const,
  text: 'DRAFT',
  style,
  opacity: 0.3,
  rotation: 0,
  position: 'center' as const,
  pages: [0, 1],
};
afterEach(() => {
  documentStore.getState().close();
  uiStore.getState().setBusy(null);
});

it('PDF applied watermark and header-footer groups can be selected and removed after later edits', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'decorated.pdf', bytes: await makeFixture('two-pages') });
  expect(await decorationActions.watermark(watermark)).toBe(true);
  const watermarkId = readDecorationGroups(documentStore.getState().doc!)[0]!.id;
  expect(
    await decorationActions.headerFooter({
      header: { left: 'Header' },
      footer: { center: 'Footer' },
      margin: 30,
      style,
      pages: [0, 1],
    }),
  ).toBe(true);
  expect(readDecorationGroups(documentStore.getState().doc!)[0]!.id).toBe(watermarkId);
  expect(
    await runDocumentOp('laterDrawing', (doc) => {
      insertObject(
        doc,
        0,
        createRectObject(doc, 10, 10, 20, 20, { fill: { r: 0, g: 0, b: 255, a: 255 } }),
      );
      for (const object of createTextObjects(doc, 'Original body', style, {
        x: 40,
        y: 500,
        anchor: 'left',
      }))
        insertObject(doc, 0, object);
      generateContent(doc, 0);
    }),
  ).toBe(true);
  await attachToCurrentDocument();
  const run = readPage(editorStore, 0).runs.find((item) => item.text.includes('Original body'))!;
  expect(run).toBeDefined();
  editorStore.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'Later body edit' }),
  );
  const beforeRemoval = await currentDocumentBytes();
  const history = historyStore.getState().past.length;
  expect(await decorationActions.remove(watermarkId)).toBe(true);
  // the text edit made before it is its own step, then the removal
  expect(historyStore.getState().past).toHaveLength(history + 2);
  const doc = documentStore.getState().doc!;
  expect(extractPageText(doc, 0)).toContain('Later body edit');
  expect(extractPageText(doc, 0)).toContain('Header');
  expect(extractPageText(doc, 0)).not.toContain('DRAFT');
  expect(extractPageText(doc, 1)).not.toContain('DRAFT');
  expect(readDecorationGroups(doc).map((group) => group.kind)).toEqual(['header-footer']);
  expect(
    Array.from({ length: doc.m.FPDFPage_CountObjects(doc.page(0)) }, (_, i) =>
      doc.m.FPDFPageObj_GetType(doc.m.FPDFPage_GetObject(doc.page(0), i)),
    ),
  ).toContain(2);
  const afterRemoval = documentStore.getState().file!.bytes;
  expect(await undoDocumentOp()).toBe(true);
  expect(documentStore.getState().file!.bytes).toEqual(beforeRemoval);
  expect(extractPageText(documentStore.getState().doc!, 0)).toContain('Later body edit');
  expect(readDecorationGroups(documentStore.getState().doc!)).toHaveLength(2);
  expect(await redoDocumentOp()).toBe(true);
  expect(documentStore.getState().file!.bytes).toEqual(afterRemoval);
});

it.each(['watermark', 'header-footer'] as const)(
  'PDF decoration removal undo restores only the removed group and preserves unrelated content (%s)',
  async (kind) => {
    await documentStore
      .getState()
      .openBytes({ name: 'decorated.pdf', bytes: await makeFixture('two-pages') });
    expect(await decorationActions.watermark(watermark)).toBe(true);
    expect(
      await decorationActions.headerFooter({
        header: { left: 'Header' },
        footer: { center: 'Footer' },
        margin: 30,
        style,
        pages: [0, 1],
      }),
    ).toBe(true);
    const groups = readDecorationGroups(documentStore.getState().doc!);
    const chosen = groups.find((group) => group.kind === kind)!;
    const before = documentStore.getState().file!.bytes;
    expect(await decorationActions.remove(chosen.id)).toBe(true);
    expect(readDecorationGroups(documentStore.getState().doc!)).toEqual(
      groups.filter((group) => group.id !== chosen.id),
    );
    const after = documentStore.getState().file!.bytes;
    expect(await undoDocumentOp()).toBe(true);
    expect(documentStore.getState().file!.bytes).toEqual(before);
    expect(readDecorationGroups(documentStore.getState().doc!)).toEqual(groups);
    expect(await redoDocumentOp()).toBe(true);
    expect(documentStore.getState().file!.bytes).toEqual(after);
    const history = historyStore.getState().past.length;
    expect(await decorationActions.remove(chosen.id)).toBe(false);
    expect(historyStore.getState().past).toHaveLength(history);
  },
);

it.each(['cancel', 'permission', 'document'] as const)(
  'PDF decoration selection rechecks permission and cancels stale or disposed work (%s)',
  async (reason) => {
    await documentStore
      .getState()
      .openBytes({ name: 'decorated.pdf', bytes: await makeFixture('two-pages') });
    await decorationActions.watermark(watermark);
    const owner = documentStore.getState().doc!;
    const id = readDecorationGroups(owner)[0]!.id;
    const abort = new AbortController();
    let allowed = true;
    const operation = decorationActions.remove(id, {
      document: owner,
      signal: abort.signal,
      canApply: () => allowed,
    });
    if (reason === 'cancel') abort.abort();
    if (reason === 'permission') allowed = false;
    if (reason === 'document') documentStore.getState().close();
    expect(await operation).toBe(false);
    if (reason !== 'document') {
      expect(documentStore.getState().doc).toBe(owner);
      expect(readDecorationGroups(owner)[0]!.id).toBe(id);
      expect(historyStore.getState().past).toHaveLength(1);
    } else expect(historyStore.getState().past).toHaveLength(0);
  },
);
