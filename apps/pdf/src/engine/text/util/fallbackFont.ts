// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import type { RGBA } from '@/engine/text/types';
import { FontRef } from '@/engine/text/model/FontRef';
import { writeUtf16 } from '@/engine/text/pdfiumShim';
import { fallbackFontFor, familyFontFor, type FallbackFont } from '@/engine/fonts/fallback';
import { isBoldFamily, isItalicFamily } from '@/engine/text/util/fontFamily';
import { setCharcodesOn } from '../charcode/charcodeRegistry';

// Text in a subset the editor made (docs/spec/fonts.md, PDF editor): the chosen
// family's face (a GladOffice or device font) or the Unicode fallback. Preparing a
// subset is async (`ensureFamilyFont`, `ensureFontsForText`); emitting is not, so
// it reads what was prepared and returns 0 when nothing draws the text.

// Composite (CID) TrueType, so SetText can address code points beyond 255.
const FPDF_FONT_TRUETYPE = 2;

interface ExtendedPdfiumRuntime {
  HEAPU8: Uint8Array;
}

/** Objects emitted in a chosen family's own face, per document. */
let familyEmits = new WeakMap<EditorDocument, Map<string, number>>();

/** How many objects this document has emitted in `family`'s own face. */
export function familyEmitCount(doc: EditorDocument, family: string): number {
  return familyEmits.get(doc)?.get(family) ?? 0;
}

/** Test hook: forget the per-document emit counts. */
export function resetFamilyEmits(): void {
  familyEmits = new WeakMap();
}

// Embed a prepared subset into `doc` once and return its FPDF font handle, or 0.
// Freed with the document, along with its backing WASM buffer.
export function loadFontInto(doc: EditorDocument, font: FallbackFont): number {
  const existing = doc.ownedFont(font.id);
  if (existing) return existing.pointer;
  const bytes = font.bytes;
  const m = doc.module;
  const len = bytes.length;
  const ptr = m.pdfium.wasmExports.malloc(len);
  if (!ptr) return 0;
  try {
    (m.pdfium as typeof m.pdfium & ExtendedPdfiumRuntime).HEAPU8.set(bytes, ptr);
    const fontPtr = m.FPDFText_LoadFont(doc.docPtr, ptr, len, FPDF_FONT_TRUETYPE, true);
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
          style: isItalicFamily(font.family) ? 'italic' : 'normal',
          weight: isBoldFamily(font.family) ? 'bold' : 'normal',
          bundled: false,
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
function measureRightEdge(m: EditorDocument['module'], ptr: number): number {
  const l = m.pdfium.wasmExports.malloc(4);
  const b = m.pdfium.wasmExports.malloc(4);
  const r = m.pdfium.wasmExports.malloc(4);
  const t = m.pdfium.wasmExports.malloc(4);
  try {
    if (!m.FPDFPageObj_GetBounds(ptr, l, b, r, t)) return 0;
    return m.pdfium.getValue(r, 'float');
  } finally {
    m.pdfium.wasmExports.free(l);
    m.pdfium.wasmExports.free(b);
    m.pdfium.wasmExports.free(r);
    m.pdfium.wasmExports.free(t);
  }
}

interface CreateTextObjModule {
  FPDFPageObj_CreateTextObj?: (doc: number, font: number, size: number) => number;
}

// Emit ONE text object for `text` in `font`, placed at (x, y) with `fill` and
// inserted into the page. 0 when it cannot be drawn or measured ~0 wide.
function emitInFont(
  doc: EditorDocument,
  page: Page,
  font: FallbackFont | null,
  text: string,
  size: number,
  fill: RGBA,
  x: number,
  y: number,
): number {
  if (!font || text.length === 0) return 0;
  const handle = loadFontInto(doc, font);
  if (!handle) return 0;
  const m = doc.module;
  const create = (m as unknown as CreateTextObjModule).FPDFPageObj_CreateTextObj;
  if (typeof create !== 'function') return 0;
  const fp = create(doc.docPtr, handle, size);
  if (!fp) return 0;
  const tp = writeUtf16(m, text);
  try {
    if ([...text].some((ch) => ch.codePointAt(0)! > 0xffff)) {
      // PDFium's SetText path can split surrogate pairs. Embedded TrueType
      // composite fonts use glyph IDs as CIDs, with a full UTF-16 ToUnicode map.
      if (
        !setCharcodesOn(
          m,
          fp,
          [...text].map((ch) => font.coverage.get(ch.codePointAt(0)!) ?? 0),
        )
      ) {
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
  const visible = text.replace(/\s+/g, '').length;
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

// Emit ONE text object for `text` in the Unicode fallback subset that draws it.
export function emitFallbackTextObject(
  doc: EditorDocument,
  page: Page,
  text: string,
  size: number,
  fill: RGBA,
  x: number,
  y: number,
): number {
  return emitInFont(doc, page, fallbackFontFor(text), text, size, fill, x, y);
}

// Emit ONE text object for `text` in a prepared subset of `family`'s own face.
// 0 when no subset draws the whole text: the caller substitutes.
export function emitFamilyTextObject(
  doc: EditorDocument,
  page: Page,
  family: string,
  text: string,
  size: number,
  fill: RGBA,
  x: number,
  y: number,
): number {
  const ptr = emitInFont(doc, page, familyFontFor(family, text), text, size, fill, x, y);
  if (ptr) {
    let counts = familyEmits.get(doc);
    if (!counts) familyEmits.set(doc, (counts = new Map()));
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  return ptr;
}
