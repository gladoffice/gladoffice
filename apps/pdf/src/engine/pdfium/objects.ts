// SPDX-License-Identifier: Apache-2.0
/**
 * Shared page-object helpers for decorations (header/footer, page numbers,
 * watermarks, backgrounds): text in a base-14 face or a subset of the Unicode
 * fallback, images, rectangles, opacity and rotation.
 */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { free, readF32, withAlloc, withUtf16, writeBytes } from './memory';
import {
  ensureFontsForText,
  fallbackFontFor,
  fallbackSegments,
  needsScriptFont,
} from '../fonts/fallback';
import { createBitmapImageObject, type DecodedImage } from '../text/pdfiumBitmapUtils';
import { setCharcodesOn } from '../text/charcode/charcodeRegistry';

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type Base14 =
  | 'Helvetica'
  | 'Helvetica-Bold'
  | 'Helvetica-Oblique'
  | 'Times-Roman'
  | 'Times-Bold'
  | 'Times-Italic'
  | 'Courier'
  | 'Courier-Bold';

export interface TextStyle {
  font: Base14;
  size: number;
  color: RGBA;
}

const FPDF_FONT_TRUETYPE = 2;

/** True when WinAnsi (base-14) can represent every character. */
export function isLatin1(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp > 0xff && !'–—‘’“”•…€™'.includes(ch)) return false;
  }
  return true;
}

/** A font handle for `text`: the base-14 face, or the fallback for non-Latin text. Returns 0 when nothing can draw it. */
function fontFor(doc: PdfDocument, text: string, base14: Base14): { font: number; owned: boolean } {
  const m = doc.m;
  if (isLatin1(text))
    return {
      font: doc.font(`base14:${base14}`, () => m.FPDFText_LoadStandardFont(doc.handle, base14)),
      owned: false,
    };
  const fallback = fallbackFontFor(text);
  if (!fallback) return { font: 0, owned: false };
  const font = doc.font(fallback.id, () => {
    const ptr = writeBytes(m, fallback.bytes);
    try {
      return m.FPDFText_LoadFont(doc.handle, ptr, fallback.bytes.length, FPDF_FONT_TRUETYPE, true);
    } finally {
      // PDFium copies the program into the document; the heap copy can go.
      free(m, ptr);
    }
  });
  return { font, owned: false };
}

export interface Bounds {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

export function objectBounds(doc: PdfDocument, obj: number): Bounds {
  const m = doc.m;
  return withAlloc(m, 16, (p) => {
    m.FPDFPageObj_GetBounds(obj, p, p + 4, p + 8, p + 12);
    return {
      left: readF32(m, p),
      bottom: readF32(m, p + 4),
      right: readF32(m, p + 8),
      top: readF32(m, p + 12),
    };
  });
}

export function objectsBounds(doc: PdfDocument, objects: number[]): Bounds {
  const bounds = objects.map((obj) => objectBounds(doc, obj));
  return {
    left: Math.min(...bounds.map((b) => b.left)),
    right: Math.max(...bounds.map((b) => b.right)),
    bottom: Math.min(...bounds.map((b) => b.bottom)),
    top: Math.max(...bounds.map((b) => b.top)),
  };
}

/** Whether the placed ink is wholly inside the visible page. */
export function objectsFitPage(
  doc: PdfDocument,
  objects: number[],
  page: { width: number; height: number },
): boolean {
  const b = objectsBounds(doc, objects);
  return (
    objects.length > 0 &&
    b.left >= 0 &&
    b.bottom >= 0 &&
    b.right <= page.width &&
    b.top <= page.height
  );
}

interface TextPlacement {
  /** Anchor point in page user space. */
  x: number;
  y: number;
  /** Which point of the text box sits on the anchor. */
  anchor: 'left' | 'center' | 'right';
  /** Vertical anchor: baseline (default), 'middle' centres the ink box on y. */
  vertical?: 'baseline' | 'middle';
  /** Rotation in degrees, counter-clockwise, about the anchor. */
  rotation?: number;
  opacity?: number;
}

/**
 * Create (but do not insert) a text object. Returns 0 when the text cannot be
 * drawn (non-Latin text without the fallback font loaded).
 */
export function createTextObject(
  doc: PdfDocument,
  text: string,
  style: TextStyle,
  place: TextPlacement,
): number {
  const m = doc.m;
  const { font } = fontFor(doc, text, style.font);
  if (!font) return 0;
  const obj = m.FPDFPageObj_CreateTextObj(doc.handle, font, style.size);
  if (!obj) throw new PdfError('INTERNAL', 'FPDFPageObj_CreateTextObj failed');
  const fallback = fallbackFontFor(text);
  if (fallback && [...text].some((ch) => ch.codePointAt(0)! > 0xffff)) {
    if (
      !setCharcodesOn(
        m,
        obj,
        [...text].map((ch) => fallback.coverage.get(ch.codePointAt(0)!) ?? 0),
      )
    ) {
      m.FPDFPageObj_Destroy(obj);
      throw new PdfError('INTERNAL', 'Cannot encode supplementary characters');
    }
  } else if (!withUtf16(m, text, (ptr) => m.FPDFText_SetText(obj, ptr))) {
    m.FPDFPageObj_Destroy(obj);
    throw new PdfError('INTERNAL', 'Cannot set the PDF text');
  }
  const alpha = Math.round(Math.max(0, Math.min(1, place.opacity ?? 1)) * (style.color.a ?? 255));
  m.FPDFPageObj_SetFillColor(obj, style.color.r, style.color.g, style.color.b, alpha);
  placeObjects(doc, [obj], place);
  return obj;
}

/** Moves `objects`, drawn about a baseline at the origin, to where `place` wants them. */
function placeObjects(doc: PdfDocument, objects: number[], place: TextPlacement): void {
  const b = objectsBounds(doc, objects);
  const dx =
    place.anchor === 'center'
      ? -(b.left + b.right) / 2
      : place.anchor === 'right'
        ? -b.right
        : -b.left;
  const dy = place.vertical === 'middle' ? -(b.bottom + b.top) / 2 : 0;
  const rad = ((place.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // T = translate(x,y) · rotate · translate(dx,dy)  (applied to the object's own coordinates)
  for (const obj of objects)
    doc.m.FPDFPageObj_Transform(
      obj,
      cos,
      sin,
      -sin,
      cos,
      place.x + dx * cos - dy * sin,
      place.y + dx * sin + dy * cos,
    );
}

/** A text group with regional/rare-character fallback and a shared anchor. */
export function createTextObjects(
  doc: PdfDocument,
  text: string,
  style: TextStyle,
  place: TextPlacement,
): number[] {
  const parts = isLatin1(text) ? [text] : fallbackSegments(text);
  if (parts.length === 1) {
    const obj = createTextObject(doc, text, style, place);
    return obj ? [obj] : [];
  }
  const m = doc.m;
  const objects: number[] = [];
  let cursor = 0;
  try {
    for (const part of parts) {
      const obj = createTextObject(doc, part, style, {
        x: cursor,
        y: 0,
        anchor: 'left',
        opacity: place.opacity,
      });
      if (!obj) throw new PdfError('INTERNAL', 'The text contains unsupported characters');
      objects.push(obj);
      // A fallback subset is addressed by glyph id, base-14 by code point.
      const program = isLatin1(part) ? null : fallbackFontFor(part);
      const advance = withAlloc(m, 4, (p) =>
        [...part].reduce((sum, ch) => {
          const cp = ch.codePointAt(0)!;
          const code = program ? (program.coverage.get(cp) ?? cp) : cp;
          if (!m.FPDFFont_GetGlyphWidth(m.FPDFTextObj_GetFont(obj), code, style.size, p))
            return sum;
          return sum + readF32(m, p);
        }, 0),
      );
      cursor += advance || objectBounds(doc, obj).right - cursor;
    }
    placeObjects(doc, objects, place);
    return objects;
  } catch (error) {
    for (const obj of objects) m.FPDFPageObj_Destroy(obj);
    throw error;
  }
}

/** Draws the texts of one decoration on `doc`, as often as asked; `close` comes after the last. */
export interface MarkTexts {
  objects(text: string, place: Omit<TextPlacement, 'opacity'>): number[];
  close(): void;
}

/** Prepares the fonts for `texts`, every one that will be drawn, in any script. */
export async function markTexts(
  doc: PdfDocument,
  texts: string[],
  style: TextStyle,
  opacity = 1,
): Promise<MarkTexts> {
  const plain = texts.filter((text) => !isLatin1(text) && !needsScriptFont(text));
  if (plain.length) await ensureFontsForText(plain.join(' '));
  const others = [...new Set(texts.filter(needsScriptFont))];
  const forms = others.length
    ? await (await import('./script-marks')).scriptForms(doc, others, style, opacity)
    : undefined;
  return {
    objects(text, place) {
      const form = forms?.get(text);
      if (!form) return createTextObjects(doc, text, style, { ...place, opacity });
      const mark = doc.m.FPDF_NewFormObjectFromXObject(form);
      if (!mark) throw new PdfError('INTERNAL', 'Cannot place the text of a mark');
      doc.m.FPDFPageObj_Transform(mark, 1, 0, 0, 1, 0, -style.size);
      placeObjects(doc, [mark], place);
      return [mark];
    },
    close: () => forms?.forEach((form) => doc.m.FPDF_CloseXObject(form)),
  };
}

interface RectStyle {
  fill?: RGBA;
  stroke?: RGBA;
  strokeWidth?: number;
  opacity?: number;
}

/** A filled/stroked rectangle page object (not inserted). */
export function createRectObject(
  doc: PdfDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  style: RectStyle,
): number {
  const m = doc.m;
  const obj = m.FPDFPageObj_CreateNewRect(x, y, w, h);
  if (!obj) throw new PdfError('INTERNAL', 'FPDFPageObj_CreateNewRect failed');
  const opacity = Math.max(0, Math.min(1, style.opacity ?? 1));
  if (style.fill)
    m.FPDFPageObj_SetFillColor(
      obj,
      style.fill.r,
      style.fill.g,
      style.fill.b,
      Math.round(style.fill.a * opacity),
    );
  if (style.stroke) {
    m.FPDFPageObj_SetStrokeColor(
      obj,
      style.stroke.r,
      style.stroke.g,
      style.stroke.b,
      Math.round(style.stroke.a * opacity),
    );
    m.FPDFPageObj_SetStrokeWidth(obj, style.strokeWidth ?? 1);
  }
  m.FPDFPath_SetDrawMode(obj, style.fill ? 1 : 0, !!style.stroke);
  return obj;
}

export interface ImageSource {
  rgba?: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  jpeg?: Uint8Array;
}

/**
 * Create an image object drawn into the rectangle (x, y, w, h) with optional
 * rotation (degrees, about the rectangle centre). Not inserted; the caller
 * inserts it (JPEG sources are inserted by PDFium's helper and returned).
 */
export function createImageObject(
  doc: PdfDocument,
  pageIndex: number,
  image: ImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  rotation = 0,
  opacity = 1,
): number {
  const m = doc.m;
  const page = doc.page(pageIndex);
  let obj = 0;
  if (image.jpeg) {
    obj = m.FPDFPageObj_NewImageObj(doc.handle);
    const ptr = writeBytes(m, image.jpeg);
    const ok = m.EPDFImageObj_SetJpeg(page, 0, obj, ptr, image.jpeg.length);
    free(m, ptr);
    if (!ok) {
      m.FPDFPageObj_Destroy(obj);
      obj = 0;
    } else {
      m.FPDFPageObj_Transform(obj, w, 0, 0, h, x, y);
    }
  }
  if (!obj && image.rgba) {
    const decoded: DecodedImage = {
      rgba:
        image.rgba instanceof Uint8Array
          ? image.rgba
          : new Uint8Array(image.rgba.buffer, image.rgba.byteOffset, image.rgba.byteLength),
      width: image.width,
      height: image.height,
    };
    obj = createBitmapImageObject(m, doc.handle, page, decoded, x, y, w, h) ?? 0;
  }
  if (!obj) throw new PdfError('INTERNAL', 'Cannot create image object');
  if (rotation) {
    const rad = (rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const cx = x + w / 2;
    const cy = y + h / 2;
    m.FPDFPageObj_Transform(
      obj,
      cos,
      sin,
      -sin,
      cos,
      cx - cx * cos + cy * sin,
      cy - cx * sin - cy * cos,
    );
  }
  if (opacity < 1) {
    // Images take their constant alpha from the fill colour's alpha channel.
    m.FPDFPageObj_SetFillColor(obj, 0, 0, 0, Math.round(Math.max(0, opacity) * 255));
  }
  return obj;
}

export function insertObject(
  doc: PdfDocument,
  pageIndex: number,
  obj: number,
  atIndex?: number,
): void {
  const m = doc.m;
  const page = doc.page(pageIndex);
  if (atIndex !== undefined) {
    if (!m.FPDFPage_InsertObjectAtIndex(page, obj, atIndex)) m.FPDFPage_InsertObject(page, obj);
  } else {
    m.FPDFPage_InsertObject(page, obj);
  }
}

export function generateContent(doc: PdfDocument, pageIndex: number): void {
  const page = doc.page(pageIndex);
  if (!doc.m.FPDFPage_GenerateContent(page))
    throw new PdfError('INTERNAL', `FPDFPage_GenerateContent failed for page ${pageIndex + 1}`);
}
