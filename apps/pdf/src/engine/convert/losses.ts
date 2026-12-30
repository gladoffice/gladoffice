// SPDX-License-Identifier: Apache-2.0
import { annotTypeName, mayHaveAnnotations, readAnnotations } from '../pdfium/annots';
import type { PdfDocument } from '../pdfium/document';

/** The comments and marks by type, which a conversion to Office drops (conversions.md, What a PDF
 * conversion loses). */
export function droppedAnnotations(doc: PdfDocument): Record<string, number> {
  const counts: Record<string, number> = {};
  for (let index = 0; index < doc.pageCount; index++) {
    if (!mayHaveAnnotations(doc, index)) continue;
    for (const { subtype } of readAnnotations(doc, index)) {
      const name = annotTypeName(subtype);
      counts[name] = (counts[name] ?? 0) + 1;
    }
  }
  return counts;
}
