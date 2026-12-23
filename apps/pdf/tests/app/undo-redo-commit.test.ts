// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { PdfDocument } from '@/engine/pdfium/document';
import { rotatePages } from '@/engine/pdfium/pages';

const rotations = () => documentStore.getState().pages.map((page) => page.rotation);

beforeEach(async () => {
  uiStore.setState({ busy: null, errorDialog: null });
  await documentStore
    .getState()
    .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
  expect(await pageActions.rotate([0], 1)).toBe(true);
  expect(await pageActions.rotate([1], 1)).toBe(true);
  documentStore.getState().setDirty(false);
});

describe('undo and redo', () => {
  it('undo whose replacement is refused keeps the history step and the clean state', async () => {
    documentStore.setState({ loading: true });
    const undone = await undoDocumentOp();
    documentStore.setState({ loading: false });
    expect(undone).toBe(false);
    expect(rotations()).toEqual([1, 1]);
    expect(historyStore.getState().past).toHaveLength(2);
    expect(historyStore.getState().future).toHaveLength(0);
    expect(documentStore.getState().dirty).toBe(false);
  });

  it('redo whose replacement is refused keeps the redo step and the clean state', async () => {
    expect(await undoDocumentOp()).toBe(true);
    documentStore.getState().setDirty(false);
    documentStore.setState({ loading: true });
    const redone = await redoDocumentOp();
    documentStore.setState({ loading: false });
    expect(redone).toBe(false);
    expect(rotations()).toEqual([1, 0]);
    expect(historyStore.getState().past).toHaveLength(1);
    expect(historyStore.getState().future).toHaveLength(1);
    expect(documentStore.getState().dirty).toBe(false);
  });

  it('undo during a running document operation is ignored and the operation commits', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const op = runDocumentOp('slow', async (doc) => {
      await gate;
      rotatePages(doc, [0], 1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await undoDocumentOp()).toBe(false);
    expect(await redoDocumentOp()).toBe(false);
    release();
    expect(await op).toBe(true);
    expect(rotations()).toEqual([2, 1]);
    expect(historyStore.getState().past).toHaveLength(3);
  });

  it('undo while the busy overlay is shown is ignored', async () => {
    uiStore.getState().setBusy('ocr');
    expect(await undoDocumentOp()).toBe(false);
    uiStore.getState().setBusy(null);
    expect(rotations()).toEqual([1, 1]);
    expect(historyStore.getState().past).toHaveLength(2);
  });

  it('undo and redo pressed during a running undo run after it, in order', async () => {
    const open = PdfDocument.open.bind(PdfDocument);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held = vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
      await gate;
      return open(...args);
    });
    const first = undoDocumentOp();
    await vi.waitFor(() => expect(held).toHaveBeenCalled());
    const rest = [undoDocumentOp(), redoDocumentOp(), undoDocumentOp()];
    release();
    expect(await Promise.all([first, ...rest])).toEqual([true, true, true, true]);
    expect(rotations()).toEqual([0, 0]);
    expect(historyStore.getState().future).toHaveLength(2);
    held.mockRestore();
  });

  it('undo and redo still restore and mark the document dirty', async () => {
    expect(await undoDocumentOp()).toBe(true);
    expect(rotations()).toEqual([1, 0]);
    expect(documentStore.getState().dirty).toBe(true);
    expect(await redoDocumentOp()).toBe(true);
    expect(rotations()).toEqual([1, 1]);
    expect(historyStore.getState().past).toHaveLength(2);
  });
});
