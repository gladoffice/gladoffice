// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from "@/engine/text/model/EditorDocument";
import type { Page } from "@/engine/text/model/Page";
import type { RGBA } from "@/engine/text/types";
import { FontRef } from "@/engine/text/model/FontRef";
import { writeUtf16 } from "@/engine/text/pdfiumShim";
import { fallbackFontFor, preloadFallbackFontBytes } from "@/engine/fonts/fallback";
import { setCharcodesOn } from '../charcode/charcodeRegistry';
export { preloadFallbackFontBytes } from "@/engine/fonts/fallback";

const FPDF_FONT_TRUETYPE = 2;

interface ExtendedPdfiumRuntime {
  HEAPU8: Uint8Array;
}

/** Test/debug hook: the default fallback program is loaded. */
export function isFallbackFontReady(): boolean {
  return !!fallbackFontFor("A");
}

// Embed the Unicode fallback font into `doc` (once) and return its FPDF font
// handle, or 0 when the bytes aren't ready or the load failed.
export function loadFallbackFontInto(doc: EditorDocument, text = "A"): number {
  const font = fallbackFontFor(text);
  if (!font) {
    void preloadFallbackFontBytes();
    return 0;
  }
  const existing = doc.ownedFont(font.id);
  if (existing) return existing.pointer;
  const bytes = font.bytes;

  const m = doc.module;
  const len = bytes.length;
  const ptr = m.pdfium.wasmExports.malloc(len);
  if (!ptr) return 0;
  try {
    (m.pdfium as typeof m.pdfium & ExtendedPdfiumRuntime).HEAPU8.set(
      bytes,
      ptr,
    );
    const fontPtr = m.FPDFText_LoadFont(
      doc.docPtr,
      ptr,
      len,
      FPDF_FONT_TRUETYPE,
      true,
    );
    if (!fontPtr) {
      m.pdfium.wasmExports.free(ptr);
      return 0;
    }
    doc.registerOwnedFont(
      new FontRef({
        id: font.id,
        descriptor: {
          id: font.id,
          family: font.family,
          style: "normal",
          weight: "normal",
          bundled: true,
        },
        pointer: fontPtr,
        owned: true,
        // Free BOTH the font handle and its backing buffer on doc dispose.
        closeFn: (p) => {
          try {
            m.FPDFFont_Close(p);
          } catch {
            /* best-effort */
          }
          try {
            m.pdfium.wasmExports.free(ptr);
          } catch {
            /* best-effort */
          }
        },
      }),
    );
    return fontPtr;
  } catch {
    try {
      m.pdfium.wasmExports.free(ptr);
    } catch {
      /* best-effort */
    }
    return 0;
  }
}

/** Right edge (PDF points) of an object's visible bbox, or 0 if unmeasurable. */
function measureRightEdge(m: EditorDocument["module"], ptr: number): number {
  const l = m.pdfium.wasmExports.malloc(4);
  const b = m.pdfium.wasmExports.malloc(4);
  const r = m.pdfium.wasmExports.malloc(4);
  const t = m.pdfium.wasmExports.malloc(4);
  try {
    if (!m.FPDFPageObj_GetBounds(ptr, l, b, r, t)) return 0;
    return m.pdfium.getValue(r, "float");
  } finally {
    m.pdfium.wasmExports.free(l);
    m.pdfium.wasmExports.free(b);
    m.pdfium.wasmExports.free(r);
    m.pdfium.wasmExports.free(t);
  }
}

interface CreateTextObjModule {
  FPDFPageObj_CreateTextObj?: (
    doc: number,
    font: number,
    size: number,
  ) => number;
}

// Emit ONE text object for `text` in the embedded Unicode fallback font, placed
// at (x, y) with `fill`, inserted into the page.
export function emitFallbackTextObject(
  doc: EditorDocument,
  page: Page,
  text: string,
  size: number,
  fill: RGBA,
  x: number,
  y: number,
): number {
  const fb = loadFallbackFontInto(doc, text);
  if (!fb) return 0;
  const m = doc.module;
  const create = (m as unknown as CreateTextObjModule)
    .FPDFPageObj_CreateTextObj;
  if (typeof create !== "function") return 0;
  const fp = create(doc.docPtr, fb, size);
  if (!fp) return 0;
  const tp = writeUtf16(m, text);
  try {
    const font = fallbackFontFor(text);
    if (font && [...text].some((ch) => ch.codePointAt(0)! > 0xffff)) {
      // PDFium's SetText path can split surrogate pairs. Embedded TrueType
      // composite fonts use glyph IDs as CIDs, with a full UTF-16 ToUnicode map.
      if (!setCharcodesOn(m, fp, [...text].map((ch) => font.coverage.get(ch.codePointAt(0)!) ?? 0))) {
        m.FPDFPageObj_Destroy(fp);
        return 0;
      }
    } else m.FPDFText_SetText(fp, tp);
  } finally {
    m.pdfium.wasmExports.free(tp);
  }
  m.FPDFPageObj_SetFillColor(fp, fill.r, fill.g, fill.b, fill.a);
  m.FPDFPageObj_Transform(fp, 1, 0, 0, 1, x, y);
  m.FPDFPage_InsertObject(page.pagePtr, fp);
  const right = measureRightEdge(m, fp);
  const visible = text.replace(/\s+/g, "").length;
  if (visible > 0 && right - x < visible * size * 0.05) {
    try {
      m.FPDFPage_RemoveObject(page.pagePtr, fp);
    } catch {
      /* best-effort */
    }
    try {
      m.FPDFPageObj_Destroy(fp);
    } catch {
      /* best-effort */
    }
    return 0;
  }
  return fp;
}
