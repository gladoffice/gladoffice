// SPDX-License-Identifier: Apache-2.0
import { addBatesNumbers, type BatesOptions } from '@/engine/pdfium/bates';
import {
  addBackground,
  addHeaderFooter,
  addPageNumbers,
  addWatermark,
  type BackgroundSpec,
  type HeaderFooterSpec,
  type PageNumberSpec,
  type WatermarkSpec,
} from '@/engine/pdfium/decorations';
import { removeDecorationGroup } from '@/engine/pdfium/decoration-groups';
import type { PdfDocument } from '@/engine/pdfium/document';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { useDocumentStore } from '@/app/stores/documentStore';
import { DocumentOpCancelled, runDocumentOp, type DocumentOpGuard } from './runDocumentOp';

export interface DecorationActionGuard extends DocumentOpGuard {
  document?: PdfDocument;
  signal?: AbortSignal;
  canApply?: () => boolean;
}

function captureDecorationAction(guard: DecorationActionGuard): () => void {
  const owner = guard.document ?? useDocumentStore.getState().doc;
  return () => {
    if (
      !owner ||
      owner.isDisposed ||
      useDocumentStore.getState().doc !== owner ||
      guard.signal?.aborted ||
      guard.canApply?.() === false
    )
      throw new DocumentOpCancelled();
    if (!isOwnerUnlocked(owner) && !readPermissions(owner).modify) throw new DocumentOpCancelled();
    guard.assertCurrent?.();
  };
}
export const decorationActions = {
  watermark(spec: WatermarkSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(
      'watermark',
      async (doc) => {
        await addWatermark(doc, spec);
        assertCurrent();
      },
      { ...guard, assertCurrent },
    );
  },
  headerFooter(spec: HeaderFooterSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(
      'headerFooter',
      async (doc) => {
        await addHeaderFooter(doc, spec);
        assertCurrent();
      },
      { ...guard, assertCurrent },
    );
  },
  pageNumbers(spec: PageNumberSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp('pageNumbers', (doc) => addPageNumbers(doc, spec), {
      ...guard,
      assertCurrent,
    });
  },
  bates(spec: BatesOptions, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(
      'bates',
      async (doc) => {
        await addBatesNumbers(doc, spec);
      },
      { ...guard, assertCurrent },
    );
  },
  background(spec: BackgroundSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp('background', (doc) => addBackground(doc, spec), {
      ...guard,
      assertCurrent,
    });
  },
  remove(groupId: string, guard: DecorationActionGuard = {}) {
    return runDocumentOp(
      'removeDecoration',
      (doc) => {
        if (!removeDecorationGroup(doc, groupId)) throw new DocumentOpCancelled();
      },
      { ...guard, assertCurrent: captureDecorationAction(guard) },
    );
  },
};
