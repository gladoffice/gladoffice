// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import type { ImageSource } from '@/engine/pdfium/objects';
import {
  captureSignatureField,
  signatureFieldMatches,
  placeVisualSignature,
  type SignatureFieldTarget,
} from '@/engine/pdfium/visual-signatures';
import { onPages } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import {
  DocumentOpCancelled,
  runDocumentOp,
  type DocumentOpGuard,
} from '@/app/document/runDocumentOp';

export interface VisualSignatureTarget {
  document: PdfDocument;
  field: SignatureFieldTarget;
}

export function captureVisualSignatureTarget(
  pageIndex: number,
  index: number,
): VisualSignatureTarget | null {
  const document = documentStore.getState().doc;
  if (!document) return null;
  const field = captureSignatureField(document, pageIndex, index);
  return field ? { document, field } : null;
}

/** Image decoding is owned by the dialog; only the existing document pipeline mutates. */
export async function placeCapturedVisualSignature(
  target: VisualSignatureTarget,
  image: ImageSource,
  canApply: () => boolean = () => true,
  guard: DocumentOpGuard = {},
): Promise<boolean> {
  const isCurrent = () =>
    canApply() &&
    documentStore.getState().doc === target.document &&
    !target.document.isDisposed &&
    signatureFieldMatches(target.document, target.field);
  if (!isCurrent()) return false;
  return runDocumentOp(
    `sign: ${onPages([target.field.pageIndex])}`,
    (doc) => {
      if (
        !isCurrent() ||
        placeVisualSignature(doc, target.field, image, crypto.randomUUID()) === null
      )
        throw new DocumentOpCancelled();
    },
    guard,
  );
}
