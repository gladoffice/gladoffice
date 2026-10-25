// SPDX-License-Identifier: Apache-2.0
/** Plain-text export. */
import type { PdfDocument } from '../pdfium/document';
import { extractPageText } from '../pdfium/text';

/** Text of `pages` (all by default), pages separated by a form feed. */
export function documentText(doc: PdfDocument, pages?: number[]): string {
  const list = pages ?? Array.from({ length: doc.pageCount }, (_, i) => i);
  return (
    list.map((i) => extractPageText(doc, i).replace(/\r\n?/g, '\n').trimEnd()).join('\n\f\n') + '\n'
  );
}
