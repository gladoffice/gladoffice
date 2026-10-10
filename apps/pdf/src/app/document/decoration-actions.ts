// SPDX-License-Identifier: Apache-2.0
import {
  addHeaderFooter,
  addWatermark,
  type HeaderFooterSpec,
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
  /** Capture inverse evidence from isolated native staging before live adoption. */
  onPrepared?: (document: PdfDocument) => Promise<void>;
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
        if (guard.onPrepared) {
          await guard.onPrepared(doc);
          assertCurrent();
        }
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
        if (guard.onPrepared) {
          await guard.onPrepared(doc);
          assertCurrent();
        }
      },
      { ...guard, assertCurrent },
    );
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
