// SPDX-License-Identifier: Apache-2.0
import './pdfium';
import { createBlankDocument } from '@/engine/pdfium/create';
import { PdfDocument } from '@/engine/pdfium/document';
import { insertBlankPage } from '@/engine/pdfium/pages';
import { readF64, withAlloc, withUtf16 } from '@/engine/pdfium/memory';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { extractPageText, withTextPage } from '@/engine/pdfium/text';
import { buildClassicPdf, streamBody } from '../text/pdfFixtures';

/** Place searchable labels at known displayed positions, including rotated offset pages. */
export function addDisplayedText(
  doc: PdfDocument,
  index: number,
  text: string,
  x: number,
  y: number,
): void {
  const page = doc.page(index);
  const { width, height } = doc.pageInfo(index);
  const transform = DisplayTransform.fromPage(doc.m, page, width, height);
  const origin = transform.invert(x, y);
  const font = doc.m.FPDFText_LoadStandardFont(doc.handle, 'Helvetica');
  const obj = doc.m.FPDFPageObj_CreateTextObj(doc.handle, font, 10);
  withUtf16(doc.m, text, (ptr) => doc.m.FPDFText_SetText(obj, ptr));
  doc.m.FPDFPageObj_Transform(
    obj,
    transform.d,
    -transform.b,
    -transform.c,
    transform.a,
    origin.x,
    origin.y,
  );
  doc.m.FPDFPage_InsertObject(page, obj);
  doc.m.FPDFPage_GenerateContent(page);
}

export async function numberedPages(count: number, mixed = false): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 400 }));
  try {
    for (let i = 0; i < count; i++) {
      if (i) insertBlankPage(doc, i, { width: mixed ? 200 + i * 30 : 200, height: 400 });
      if (mixed) {
        const page = doc.page(i);
        doc.m.FPDFPage_SetMediaBox(page, 20, 30, 220 + i * 30, 430);
        doc.m.FPDFPage_SetCropBox(page, 30, 40, 210 + i * 30, 420);
        doc.m.FPDFPage_SetRotation(page, i % 4);
        doc.invalidatePageInfo(i);
      }
      if (!(mixed && i === 1)) {
        const info = doc.pageInfo(i);
        addDisplayedText(
          doc,
          i,
          `P${String(i + 1).padStart(2, '0')}`,
          info.width / 2 - 8,
          info.height / 2,
        );
      }
    }
    return doc.save();
  } finally {
    doc.dispose();
  }
}

/** Three pages of 200 by 200 points that draw the same grey picture in their middle. */
export function sharedPicture(): Uint8Array {
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: '<< /Type /Pages /Count 3 /Kids [4 0 R 5 0 R 6 0 R] /MediaBox [0 0 200 200] /Resources << /XObject << /I 3 0 R >> >> >>',
      },
      {
        num: 3,
        body: streamBody(
          '/Type /XObject /Subtype /Image /Width 200 /Height 200 /ColorSpace /DeviceGray /BitsPerComponent 8',
          'P'.repeat(40000),
        ),
      },
      ...[4, 5, 6].map((num) => ({
        num,
        body: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',
      })),
      { num: 7, body: streamBody('', 'q 100 0 0 100 50 50 cm /I Do Q') },
    ],
    1,
  );
}

export function firstCharacterBox(doc: PdfDocument, page: number, text: string) {
  const index = extractPageText(doc, page).indexOf(text);
  if (index < 0) throw new Error(`Missing text: ${text}`);
  return withTextPage(doc, page, (tp) =>
    withAlloc(doc.m, 32, (ptr) => {
      if (!doc.m.FPDFText_GetCharBox(tp, index, ptr, ptr + 8, ptr + 16, ptr + 24))
        throw new Error('Missing character bounds');
      return {
        left: readF64(doc.m, ptr),
        right: readF64(doc.m, ptr + 8),
        bottom: readF64(doc.m, ptr + 16),
        top: readF64(doc.m, ptr + 24),
      };
    }),
  );
}
