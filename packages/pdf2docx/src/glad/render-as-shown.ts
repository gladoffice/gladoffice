// SPDX-License-Identifier: Apache-2.0
import { renderPagePng, type PdfiumModule } from '../extract'
import type { PageRender } from '../ir'

const FPDF_ANNOT = 0x01

interface FormDrawing {
  /** draws the form fields of a page bound to `form` (flags as for the page) */
  _FPDF_FFLDraw?(
    form: number,
    bitmap: number,
    page: number,
    startX: number,
    startY: number,
    sizeX: number,
    sizeY: number,
    rotate: number,
    flags: number,
  ): void
}

/**
 * Load a page by index and render it as a reader shows it: annotations and form fields
 * included (the page picture an agent checks its work with). Falls back to the plain
 * render when the module has no form-fill environment.
 */
export function renderPageAsShownPng(
  m: PdfiumModule & FormDrawing,
  doc: number,
  pageIndex: number,
  scale: number,
): PageRender | null {
  const formInfo = m._PDFiumExt_OpenFormFillInfo?.() ?? 0
  const form = formInfo ? (m._PDFiumExt_InitFormFillEnvironment?.(doc, formInfo) ?? 0) : 0
  const page = m._FPDF_LoadPage(doc, pageIndex)
  try {
    if (!page) return null
    if (form) m._FORM_OnAfterLoadPage?.(page, form)
    try {
      return renderPagePng(form ? drawingForm(m, form) : m, page, scale)
    } finally {
      if (form) m._FORM_OnBeforeClosePage?.(page, form)
      m._FPDF_ClosePage(page)
    }
  } finally {
    if (form) m._PDFiumExt_ExitFormFillEnvironment?.(form)
    if (formInfo) m._PDFiumExt_CloseFormFillInfo?.(formInfo)
  }
}

/** The module, with the form's fields drawn over each page it renders */
function drawingForm(m: PdfiumModule & FormDrawing, form: number): PdfiumModule {
  const render: PdfiumModule['_FPDF_RenderPageBitmap'] = (bitmap, page, x, y, w, h, rotate) => {
    m._FPDF_RenderPageBitmap(bitmap, page, x, y, w, h, rotate, FPDF_ANNOT)
    m._FPDF_FFLDraw?.(form, bitmap, page, x, y, w, h, rotate, FPDF_ANNOT)
  }
  // inherited, not copied: the module replaces its heap views as its memory grows
  return Object.create(m, { _FPDF_RenderPageBitmap: { value: render } }) as PdfiumModule
}
