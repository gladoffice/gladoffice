// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import { PdfDocument } from '../pdfium/document';
import { saveHandle } from '../pdfium/pages';
import { readCanonicalPdf } from './compact';
import { nupCell, nupSheet, type NupOptions } from './page-tools-layout';
import { pageToolCheckpoint } from './page-tools-lifetime';
import { withoutDeleted } from './scrub';

/** Compose page XObjects, including flattened vector appearances, without changing the source. */
export async function createNup(
  bytes: Uint8Array,
  options: NupOptions,
  password?: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const source = await PdfDocument.open(bytes, password);
  const { m } = source;
  let output = 0;
  try {
    if (!source.pageCount) throw new PdfError('INVALID_ARGUMENT', 'The document has no pages');
    const sheet = nupSheet(source.pageInfo(0), options);
    output = m.FPDF_CreateNewDocument();
    if (!output) throw new PdfError('INTERNAL', 'Cannot create the output document');
    for (let start = 0; start < source.pageCount; start += options.perSheet) {
      await pageToolCheckpoint(signal);
      const page = m.FPDFPage_New(output, start / options.perSheet, sheet.width, sheet.height);
      if (!page) throw new PdfError('INTERNAL', 'Cannot create an output sheet');
      try {
        for (
          let index = start;
          index < Math.min(start + options.perSheet, source.pageCount);
          index++
        ) {
          const input = source.page(index);
          // Flatten only visible appearances. PDFium's screen flattener does not
          // consistently honor NoView, which would expose hidden field values.
          // This document is the isolated input copy, never the editable source.
          for (
            let annotIndex = m.FPDFPage_GetAnnotCount(input) - 1;
            annotIndex >= 0;
            annotIndex--
          ) {
            const annot = m.FPDFPage_GetAnnot(input, annotIndex);
            let visible: boolean;
            try {
              visible = (m.FPDFAnnot_GetFlags(annot) & (1 | 2 | 32)) === 0;
            } finally {
              m.FPDFPage_CloseAnnot(annot);
            }
            if (!visible) m.FPDFPage_RemoveAnnot(input, annotIndex);
          }
          if (m.FPDFPage_GetAnnotCount(input) > 0 && m.FPDFPage_Flatten(input, 0) === 0)
            throw new PdfError('INTERNAL', 'Cannot preserve page annotation appearances');
          source.releasePage(index);
          const info = source.pageInfo(index);
          const cell = nupCell(index - start, sheet, options.direction);
          const scale = Math.min(cell.width / info.width, cell.height / info.height);
          const xobject = m.FPDF_NewXObjectFromPage(output, source.handle, index);
          if (!xobject) throw new PdfError('INTERNAL', 'Cannot import a source page');
          try {
            const object = m.FPDF_NewFormObjectFromXObject(xobject);
            if (!object) throw new PdfError('INTERNAL', 'Cannot place a source page');
            // PDFium's page XObject already contains crop-origin and rotation normalization.
            m.FPDFPageObj_Transform(
              object,
              scale,
              0,
              0,
              scale,
              cell.left + (cell.width - info.width * scale) / 2,
              cell.bottom + (cell.height - info.height * scale) / 2,
            );
            m.FPDFPage_InsertObject(page, object);
          } finally {
            m.FPDF_CloseXObject(xobject);
          }
        }
        if (options.separator) {
          const line = (x1: number, y1: number, x2: number, y2: number) => {
            const object = m.FPDFPageObj_CreateNewPath(x1, y1);
            if (!object) throw new PdfError('INTERNAL', 'Cannot create a separator');
            m.FPDFPath_LineTo(object, x2, y2);
            // Document ink, independent of chrome theme (legacy separator appearance).
            m.FPDFPageObj_SetStrokeColor(object, 158, 158, 158, 255);
            m.FPDFPageObj_SetStrokeWidth(object, 0.75);
            m.FPDFPath_SetDrawMode(object, 0, true);
            m.FPDFPage_InsertObject(page, object);
          };
          for (let col = 1; col < sheet.cols; col++)
            line(
              (col * sheet.width) / sheet.cols,
              0,
              (col * sheet.width) / sheet.cols,
              sheet.height,
            );
          for (let row = 1; row < sheet.rows; row++)
            line(
              0,
              (row * sheet.height) / sheet.rows,
              sheet.width,
              (row * sheet.height) / sheet.rows,
            );
        }
        if (!m.FPDFPage_GenerateContent(page))
          throw new PdfError('SAVE', 'Cannot generate an output sheet');
      } finally {
        m.FPDF_ClosePage(page);
      }
    }
    const made = saveHandle(source, output);
    // each page came with its own copy of what the pages share
    return withoutDeleted(made, { pages: new Set(), info: new Set() }, () =>
      readCanonicalPdf(made),
    );
  } finally {
    if (output) m.FPDF_CloseDocument(output);
    source.dispose();
  }
}
