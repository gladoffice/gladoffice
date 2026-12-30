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
import { canModifyDocument } from '@/engine/pdfium/security';
import { documentStore } from '@/app/stores/documentStore';
import { onPages } from './edits';
import { DocumentOpCancelled, runDocumentOp, type DocumentOpGuard } from './runDocumentOp';

export interface DecorationActionGuard extends DocumentOpGuard {
  document?: PdfDocument;
  signal?: AbortSignal;
  canApply?: () => boolean;
}

function captureDecorationAction(guard: DecorationActionGuard): () => void {
  let owner = guard.document;
  return () => {
    owner ??= documentStore.getState().doc ?? undefined;
    if (
      !owner ||
      owner.isDisposed ||
      documentStore.getState().doc !== owner ||
      guard.signal?.aborted ||
      guard.canApply?.() === false
    )
      throw new DocumentOpCancelled();
    if (!canModifyDocument(owner)) throw new DocumentOpCancelled();
    guard.assertCurrent?.();
  };
}
export const decorationActions = {
  watermark(spec: WatermarkSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(
      `watermark: ${onPages(spec.pages)}`,
      async (doc) => {
        await addWatermark(doc, spec);
        assertCurrent();
      },
      { ...guard, assertCurrent, writesPages: true },
    );
  },
  headerFooter(spec: HeaderFooterSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(
      `header and footer: ${onPages(spec.pages)}`,
      async (doc) => {
        await addHeaderFooter(doc, spec);
        assertCurrent();
      },
      { ...guard, assertCurrent, writesPages: true },
    );
  },
  pageNumbers(spec: PageNumberSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    const label = `page numbers: ${onPages(spec.pages)}`;
    return runDocumentOp(label, (doc) => addPageNumbers(doc, spec), {
      ...guard,
      assertCurrent,
      writesPages: true,
    });
  },
  bates(spec: BatesOptions, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(
      `Bates numbers: ${onPages(spec.pages)}`,
      async (doc) => {
        await addBatesNumbers(doc, spec);
      },
      { ...guard, assertCurrent, writesPages: true },
    );
  },
  background(spec: BackgroundSpec, guard: DecorationActionGuard = {}) {
    const assertCurrent = captureDecorationAction(guard);
    return runDocumentOp(`background: ${onPages(spec.pages)}`, (doc) => addBackground(doc, spec), {
      ...guard,
      assertCurrent,
      writesPages: true,
    });
  },
  remove(groupId: string, guard: DecorationActionGuard = {}) {
    return runDocumentOp(
      'removeDecoration',
      (doc) => {
        if (!removeDecorationGroup(doc, groupId)) throw new DocumentOpCancelled();
      },
      { ...guard, assertCurrent: captureDecorationAction(guard), writesPages: true },
    );
  },
};
