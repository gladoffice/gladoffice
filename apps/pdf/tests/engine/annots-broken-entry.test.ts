// SPDX-License-Identifier: Apache-2.0
// Found by the PDF corpus sweep (LibreOffice's xmlsecurity tdf145312.pdf): a page whose
// /Annots array holds an entry that is not an annotation dictionary threw on every read,
// so the Comments pane showed none of the page's annotations and redaction failed.
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { readAnnotations } from '@/engine/pdfium/annots';

/** One page, /Annots = [a text note, the number 42, the note again]. PDFium rebuilds the xref. */
function brokenAnnotsPdf(): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Annots [4 0 R 5 0 R 6 0 R] >>',
    '<< /Type /Annot /Subtype /Text /Rect [10 10 30 30] /Contents (first) >>',
    '42',
    '<< /Type /Annot /Subtype /Text /Rect [50 50 70 70] /Contents (second) >>',
  ];
  let body = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

describe('annotations next to a broken /Annots entry', () => {
  it('a broken /Annots entry does not hide the page’s other annotations', async () => {
    const doc = await PdfDocument.open(brokenAnnotsPdf());
    try {
      const notes = readAnnotations(doc, 0, true);
      expect(notes.map((n) => n.contents)).toEqual(['first', 'second']);
      expect(notes.map((n) => n.index)).toEqual([0, 2]);
    } finally {
      doc.dispose();
    }
  });
});
