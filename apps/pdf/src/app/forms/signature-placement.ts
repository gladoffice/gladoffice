// SPDX-License-Identifier: Apache-2.0
import { pageObject, pageIndexOf } from '@/engine/pdfdoc/page-labels';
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
  pageObject: number;
  field: SignatureFieldTarget;
}

function currentField(target: VisualSignatureTarget): SignatureFieldTarget | null {
  const { doc, sourceGeneration } = documentStore.getState();
  if (!doc || sourceGeneration !== target.sourceGeneration) return null;
  const field = { ...target.field, pageIndex: pageIndexOf(doc, target.pageObject) };
  return signatureFieldMatches(doc, field) ? field : null;
}

export function targetIsOpen(target: VisualSignatureTarget): boolean {
  return currentField(target) !== null;
}

export function captureVisualSignatureTarget(
  pageIndex: number,
  index: number,
): VisualSignatureTarget | null {
  const { doc, sourceGeneration } = documentStore.getState();
  if (!doc) return null;
  const field = captureSignatureField(doc, pageIndex, index);
  return field ? { sourceGeneration, pageObject: pageObject(doc, pageIndex), field } : null;
}

/** Image decoding is owned by the dialog; only the existing document pipeline mutates. */
export async function placeCapturedVisualSignature(
  target: VisualSignatureTarget,
  image: ImageSource,
  canApply: () => boolean = () => true,
  guard: DocumentOpGuard = {},
): Promise<boolean> {
  const field = canApply() && currentField(target);
  if (!field) return false;
  return runDocumentOp(
    `sign: ${onPages([field.pageIndex])}`,
    (doc) => {
      if (
        !canApply() ||
        currentField(target)?.pageIndex !== field.pageIndex ||
        placeVisualSignature(doc, field, image, crypto.randomUUID()) === null
      )
        throw new DocumentOpCancelled();
    },
    guard,
  );
}
