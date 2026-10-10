// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { addSignatureField } from '@/engine/sign';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { readAnnotations, ANNOT } from '@/engine/pdfium/annots';
import {
  captureVisualSignatureTarget,
  placeCapturedVisualSignature,
} from '@/app/forms/signature-placement';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';

const image = { width: 2, height: 1, rgba: new Uint8Array([0, 0, 0, 255, 0, 0, 0, 128]) };
async function open() {
  const bytes = await addSignatureField(
    await makeFixture('blank'),
    0,
    { left: 100, bottom: 100, right: 300, top: 180 },
    'Approval',
  );
  await useDocumentStore.getState().openBytes({ name: 'signature.pdf', bytes });
  return captureVisualSignatureTarget(0, 0)!;
}
afterEach(() => useDocumentStore.getState().close());

describe('captured signature placement', () => {
  it('visual field placement uses one document undo step and redo preserves the field association', async () => {
    const target = await open();
    expect(await placeCapturedVisualSignature(target, image)).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(useDocumentStore.getState().dirty).toBe(true);
    expect(captureVisualSignatureTarget(0, 0)).toBeNull();
    expect(await undoDocumentOp()).toBe(true);
    expect(captureVisualSignatureTarget(0, 0)).not.toBeNull();
    expect(
      readAnnotations(useDocumentStore.getState().doc!, 0).filter((a) => a.subtype === ANNOT.STAMP),
    ).toHaveLength(0);
    expect(await redoDocumentOp()).toBe(true);
    expect(captureVisualSignatureTarget(0, 0)).toBeNull();
  });

  it('pending visual field placement rejects a replaced document without changing its history', async () => {
    const target = await open();
    await useDocumentStore
      .getState()
      .openBytes({ name: 'other.pdf', bytes: await makeFixture('blank') });
    expect(await placeCapturedVisualSignature(target, image)).toBe(false);
    expect(useDocumentStore.getState().file!.name).toBe('other.pdf');
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it('visual field placement rechecks disposal during the asynchronous document snapshot', async () => {
    const target = await open();
    let alive = true;
    const pending = placeCapturedVisualSignature(target, image, () => alive);
    alive = false;
    expect(await pending).toBe(false);
    expect(useDocumentStore.getState().doc).toBe(target.document);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(useDocumentStore.getState().dirty).toBe(false);
  });
});
