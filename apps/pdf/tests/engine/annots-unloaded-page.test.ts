// SPDX-License-Identifier: Apache-2.0
// Every page's comments are read after each change to the document (docs/spec/pdf-note-margin.md,
// Production mount): a page that lists none must not be loaded for it.
import { expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { pageAnnotations } from '@/app/annotations/annotationActions';
import { PdfDocument } from '@/engine/pdfium/document';

/** One page per list of annotation subtypes. PDFium rebuilds the xref. */
function pdfWith(pages: string[][]): Uint8Array {
  const kids = pages.map((_, i) => `${3 + i} 0 R`).join(' ');
  const annot = (subtype: string) =>
    `<< /Type /Annot /Subtype /${subtype} /Rect [10 10 30 30] /Contents (${subtype}) >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    ...pages.map(
      (subtypes) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Annots [${subtypes.map(annot).join(' ')}] >>`,
    ),
  ];
  const body = objects.map((object, i) => `${i + 1} 0 obj\n${object}\nendobj\n`).join('');
  return new TextEncoder().encode(
    `%PDF-1.7\n${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n%%EOF\n`,
  );
}

it('a page with only links and fields is not loaded for its comments', async () => {
  const doc = await PdfDocument.open(
    pdfWith([[], ['Link', 'Popup', 'Widget'], ['Link', 'Text'], ['Highlight']]),
  );
  try {
    const load = vi.spyOn(doc, 'page');
    const found = [0, 1, 2, 3].map((page) => pageAnnotations(doc, page, 0).map((a) => a.contents));
    expect(found).toEqual([[], [], ['Text'], ['Highlight']]);
    expect(new Set(load.mock.calls.map(([page]) => page))).toEqual(new Set([2, 3]));
  } finally {
    doc.dispose();
  }
});
