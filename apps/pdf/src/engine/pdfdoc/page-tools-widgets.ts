// SPDX-License-Identifier: Apache-2.0
import { PdfError } from '../errors';
import type { PdfDocument } from '../pdfium/document';
import { ANNOT } from '../pdfium/annots';
import { DisplayTransform } from '../text/model/DisplayTransform';

/** Flatten widgets in an isolated page, retaining ordinary source annotations. */
export function flattenPageWidgets(
  doc: PdfDocument,
  appearances: PdfDocument,
  index: number,
): void {
  const { m } = doc;
  const page = doc.page(index);
  const widgets: number[] = [];
  for (let i = 0; i < m.FPDFPage_GetAnnotCount(page); i++) {
    const annot = m.FPDFPage_GetAnnot(page, i);
    try {
      if (m.FPDFAnnot_GetSubtype(annot) === ANNOT.WIDGET) widgets.push(i);
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
  }
  if (!widgets.length) return;
  const appearancePage = appearances.page(index);
  for (let i = m.FPDFPage_CountObjects(appearancePage) - 1; i >= 0; i--) {
    const object = m.FPDFPage_GetObject(appearancePage, i);
    m.FPDFPage_RemoveObject(appearancePage, object);
    m.FPDFPageObj_Destroy(object);
  }
  let visible = 0;
  for (let i = m.FPDFPage_GetAnnotCount(appearancePage) - 1; i >= 0; i--) {
    const annot = m.FPDFPage_GetAnnot(appearancePage, i);
    let retain = false;
    try {
      // Invisible, Hidden and NoView widgets must not become visible page ink.
      retain =
        m.FPDFAnnot_GetSubtype(annot) === ANNOT.WIDGET &&
        (m.FPDFAnnot_GetFlags(annot) & (1 | 2 | 32)) === 0;
    } finally {
      m.FPDFPage_CloseAnnot(annot);
    }
    if (retain) visible++;
    else m.FPDFPage_RemoveAnnot(appearancePage, i);
  }
  if (!m.FPDFPage_GenerateContent(appearancePage))
    throw new PdfError('SAVE', 'Cannot prepare form appearances');
  if (visible) {
    // The standard flattener resolves button states and missing appearances. The
    // installed single-annotation extension loses form content after save/reopen.
    if (m.FPDFPage_Flatten(appearancePage, 0) === 0)
      throw new PdfError('INTERNAL', 'Cannot preserve form appearances');
    appearances.releasePage(index);
    const xobject = m.FPDF_NewXObjectFromPage(doc.handle, appearances.handle, index);
    if (!xobject) throw new PdfError('INTERNAL', 'Cannot import form appearances');
    try {
      const object = m.FPDF_NewFormObjectFromXObject(xobject);
      if (!object) throw new PdfError('INTERNAL', 'Cannot place form appearances');
      const info = doc.pageInfo(index);
      const transform = DisplayTransform.fromPage(m, page, info.width, info.height);
      const origin = transform.invert(0, 0);
      // The page XObject normalizes rotation and crop origin; restore raw coordinates.
      m.FPDFPageObj_Transform(
        object,
        transform.d,
        -transform.b,
        -transform.c,
        transform.a,
        origin.x,
        origin.y,
      );
      m.FPDFPage_InsertObject(page, object);
    } finally {
      m.FPDF_CloseXObject(xobject);
    }
  }
  for (const widget of widgets.reverse()) m.FPDFPage_RemoveAnnot(page, widget);
  if (!m.FPDFPage_GenerateContent(page)) throw new PdfError('SAVE', 'Cannot generate form content');
  doc.releasePage(index);
}
