// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useUiStore } from '@/app/stores/uiStore';
import { pageActions } from '@/app/document/pageActions';
import { redoDocumentOp, runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { rotatePages } from '@/engine/pdfium/pages';

const rotations = () => useDocumentStore.getState().pages.map((page) => page.rotation);

beforeEach(async () => {
  useUiStore.setState({ busy: null, errorDialog: null });
  await useDocumentStore
    .getState()
    .openBytes({ name: 'two.pdf', bytes: await makeFixture('two-pages') });
  expect(await pageActions.rotate([0], 1)).toBe(true);
  expect(await pageActions.rotate([1], 1)).toBe(true);
  useDocumentStore.getState().setDirty(false);
});

describe('undo and redo', () => {
  it('undo whose replacement is refused keeps the history step and the clean state', async () => {
    useDocumentStore.setState({ loading: true });
    const undone = await undoDocumentOp();
    useDocumentStore.setState({ loading: false });
    expect(undone).toBe(false);
    expect(rotations()).toEqual([1, 1]);
    expect(useHistoryStore.getState().past).toHaveLength(2);
    expect(useHistoryStore.getState().future).toHaveLength(0);
    expect(useDocumentStore.getState().dirty).toBe(false);
  });

  it('redo whose replacement is refused keeps the redo step and the clean state', async () => {
    expect(await undoDocumentOp()).toBe(true);
    useDocumentStore.getState().setDirty(false);
    useDocumentStore.setState({ loading: true });
    const redone = await redoDocumentOp();
    useDocumentStore.setState({ loading: false });
    expect(redone).toBe(false);
    expect(rotations()).toEqual([1, 0]);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(useHistoryStore.getState().future).toHaveLength(1);
    expect(useDocumentStore.getState().dirty).toBe(false);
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
    expect(useHistoryStore.getState().past).toHaveLength(3);
  });

  it('undo while the busy overlay is shown is ignored', async () => {
    useUiStore.getState().setBusy('ocr');
    expect(await undoDocumentOp()).toBe(false);
    useUiStore.getState().setBusy(null);
    expect(rotations()).toEqual([1, 1]);
    expect(useHistoryStore.getState().past).toHaveLength(2);
  });

  it('undo and redo still restore and mark the document dirty', async () => {
    expect(await undoDocumentOp()).toBe(true);
    expect(rotations()).toEqual([1, 0]);
    expect(useDocumentStore.getState().dirty).toBe(true);
    expect(await redoDocumentOp()).toBe(true);
    expect(rotations()).toEqual([1, 1]);
    expect(useHistoryStore.getState().past).toHaveLength(2);
  });
});
