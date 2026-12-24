// SPDX-License-Identifier: Apache-2.0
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

/** A field of the open file, not of one document: an edit replaces that, and the field is still there. */
export interface VisualSignatureTarget {
  sourceGeneration: number;
  field: SignatureFieldTarget;
}

/** Whether the document open now has the field as it was captured. */
export function targetIsOpen({ sourceGeneration, field }: VisualSignatureTarget): boolean {
  const { doc, sourceGeneration: open } = documentStore.getState();
  return !!doc && open === sourceGeneration && signatureFieldMatches(doc, field);
}

export function captureVisualSignatureTarget(
  pageIndex: number,
  index: number,
): VisualSignatureTarget | null {
  const { doc, sourceGeneration } = documentStore.getState();
  const field = doc && captureSignatureField(doc, pageIndex, index);
  return field ? { sourceGeneration, field } : null;
}

/** Image decoding is owned by the dialog; only the existing document pipeline mutates. */
export async function placeCapturedVisualSignature(
  target: VisualSignatureTarget,
  image: ImageSource,
  canApply: () => boolean = () => true,
  guard: DocumentOpGuard = {},
): Promise<boolean> {
  const isCurrent = () => canApply() && targetIsOpen(target);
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
