// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Annotations: read, create (with appearance streams), update, delete, reply. */
import { escapeText } from '@gladoffice/ooxml-repair/xml';
import { PdfError } from '../errors';
import type { PdfDocument } from './document';
import { free, readF32, readI32, withAlloc, writeF32 } from './memory';
import { readAnnotRect, writeAnnotRect, type Rect } from './links';
import {
  COLOR_INTERIOR,
  COLOR_STROKE,
  COLOR_TEXT,
  defaultAppearance,
  readColor,
  setColor,
  setStr,
  str,
  type RGB,
} from './annot-fields';
import { drawFreeText, freeTextStroke } from './freetext-da';
import {
  createImageObject,
  createRectObject,
  createTextObjects,
  objectsBounds,
  type Base14,
  type ImageSource,
  type RGBA,
} from './objects';

export const ANNOT = {
  UNKNOWN: 0,
  TEXT: 1,
  LINK: 2,
  FREETEXT: 3,
  LINE: 4,
  SQUARE: 5,
  CIRCLE: 6,
  POLYGON: 7,
  POLYLINE: 8,
  HIGHLIGHT: 9,
  UNDERLINE: 10,
  SQUIGGLY: 11,
  STRIKEOUT: 12,
  STAMP: 13,
  CARET: 14,
  INK: 15,
  POPUP: 16,
  FILEATTACHMENT: 17,
  WIDGET: 20,
  REDACT: 28,
} as const;
export type AnnotSubtype = (typeof ANNOT)[keyof typeof ANNOT];

/** A subtype as the PDF names it (/Subtype), for readers outside the app. */
export function annotTypeName(subtype: number): string {
  const key = Object.entries(ANNOT).find(([, value]) => value === subtype)?.[0];
  return key ? (ANNOT_SPELLING[key] ?? key[0] + key.slice(1).toLowerCase()) : 'Unknown';
}
const ANNOT_SPELLING: Record<string, string> = {
  FREETEXT: 'FreeText',
  POLYLINE: 'PolyLine',
  FILEATTACHMENT: 'FileAttachment',
  STRIKEOUT: 'StrikeOut',
};

/** /F flags. */
const FLAG_PRINT = 4;
const FLAG_HIDDEN = 2;
export const FLAG_LOCKED = 128;
/** EPDF standard font ids for /DA. */
const DA_FONT: Record<Base14, number> = {
  Courier: 0,
  'Courier-Bold': 1,
  Helvetica: 4,
  'Helvetica-Bold': 5,
  'Helvetica-Oblique': 7,
  'Times-Roman': 8,
  'Times-Bold': 9,
  'Times-Italic': 11,
};
export const LINE_ENDING = {
  None: 0,
  Square: 1,
  Circle: 2,
  Diamond: 3,
  OpenArrow: 4,
  ClosedArrow: 5,
  Butt: 6,
  ROpenArrow: 7,
  RClosedArrow: 8,
  Slash: 9,
} as const;

export interface Point {
  x: number;
  y: number;
}
export type { RGB };

export interface AnnotationInfo {
  index: number;
  subtype: AnnotSubtype;
  name: string;
  rect: Rect;
  contents: string;
  author: string;
  subject: string;
  modified: string;
  created: string;
  /** Stroke colour (/C; a FreeText's is in /DA); null when unset. */
  color: RGB | null;
  /** Fill colour (/IC; a FreeText's is /C); null when unset. */
  interiorColor: RGB | null;
  /** 0..1 */
  opacity: number;
  flags: number;
  strokeWidth: number;
  inReplyTo?: string;
  quads?: Rect[];
  ink?: Point[][];
  vertices?: Point[];
  line?: [Point, Point];
  iconName?: string;
  fontSize?: number;
  /** A FreeText with a callout line, the only kind with a stroke colour of its own. */
  callout?: boolean;
  hasAppearance: boolean;
}

export interface BaseSpec {
  name?: string;
  contents?: string;
  author?: string;
  subject?: string;
  color?: RGB;
  interiorColor?: RGB | null;
  opacity?: number;
  strokeWidth?: number;
  flags?: number;
}

export type AnnotationSpec = BaseSpec &
  (
    | { subtype: 9 | 10 | 11 | 12; quads: Rect[] }
    | { subtype: 1; rect: Rect; icon?: string }
    | {
        subtype: 3;
        rect: Rect;
        fontSize: number;
        font?: Base14;
        textColor?: RGB;
        align?: 0 | 1 | 2;
        callout?: Point[];
      }
    | { subtype: 5 | 6; rect: Rect }
    | { subtype: 4; start: Point; end: Point; endings?: [number, number] }
    | { subtype: 7 | 8; vertices: Point[]; endings?: [number, number] }
    | { subtype: 15; paths: Point[][] }
    | {
        subtype: 13;
        rect: Rect;
        image?: ImageSource;
        text?: string;
        stampColor?: RGB;
        font?: Base14;
      }
  );

export interface AnnotationPatch {
  /** Shift the whole annotation (rect and any geometry) by a page-space offset. */
  translate?: { dx: number; dy: number };
  contents?: string;
  author?: string;
  subject?: string;
  color?: RGB | null;
  interiorColor?: RGB | null;
  opacity?: number;
  strokeWidth?: number;
  rect?: Rect;
  flags?: number;
  fontSize?: number;
  textColor?: RGB;
}

function pdfDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

export function newAnnotName(): string {
  const hex = () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  return `otp-${hex()}-${hex()}`;
}

export function readOpacity(doc: PdfDocument, annot: number): number {
  const m = doc.m;
  return withAlloc(m, 4, (p) => (m.EPDFAnnot_GetOpacity(annot, p) ? readI32(m, p) / 255 : 1));
}

function readStrokeWidth(doc: PdfDocument, annot: number): number {
  const m = doc.m;
  // /BS << /W >> first (what EPDF writes), then the legacy /Border array.
  const bs = withAlloc(m, 4, (p) => {
    writeF32(m, p, -1);
    const style = m.EPDFAnnot_GetBorderStyle(annot, p);
    return style > 0 ? readF32(m, p) : -1;
  });
  if (bs >= 0) return bs;
  return withAlloc(m, 12, (p) =>
    m.FPDFAnnot_GetBorder(annot, p, p + 4, p + 8) ? readF32(m, p + 8) : 1,
  );
}

function pointsToHeap(doc: PdfDocument, pts: Point[]): { ptr: number; count: number } {
  const m = doc.m;
  const ptr = (m.pdfium.wasmExports as unknown as { malloc: (n: number) => number }).malloc(
    Math.max(8, pts.length * 8),
  );
  pts.forEach((p, i) => {
    writeF32(m, ptr + i * 8, p.x);
    writeF32(m, ptr + i * 8 + 4, p.y);
  });
  return { ptr, count: pts.length };
}

function readPoints(doc: PdfDocument, ptr: number, count: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < count; i++)
    out.push({ x: readF32(doc.m, ptr + i * 8), y: readF32(doc.m, ptr + i * 8 + 4) });
  return out;
}

export function unionRect(rects: Rect[]): Rect {
  return rects.reduce(
    (acc, r) => ({
      left: Math.min(acc.left, r.left),
      bottom: Math.min(acc.bottom, r.bottom),
      right: Math.max(acc.right, r.right),
      top: Math.max(acc.top, r.top),
    }),
    { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity },
  );
}

export function boundsOf(points: Point[], pad = 0): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    left: Math.min(...xs) - pad,
    bottom: Math.min(...ys) - pad,
    right: Math.max(...xs) + pad,
    top: Math.max(...ys) + pad,
  };
}

/**
 * Where a callout line from `from` meets `box`: the middle of the side nearest to it, measured
 * to the side itself, not to its middle, so the line never crosses the text (pdf-agent.md).
 */
export function calloutEnd(box: Rect, from: Point): Point {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const midX = (box.left + box.right) / 2;
  const midY = (box.bottom + box.top) / 2;
  const sides = [
    {
      end: { x: box.left, y: midY },
      d: Math.hypot(from.x - box.left, from.y - clamp(from.y, box.bottom, box.top)),
    },
    {
      end: { x: box.right, y: midY },
      d: Math.hypot(from.x - box.right, from.y - clamp(from.y, box.bottom, box.top)),
    },
    {
      end: { x: midX, y: box.bottom },
      d: Math.hypot(from.x - clamp(from.x, box.left, box.right), from.y - box.bottom),
    },
    {
      end: { x: midX, y: box.top },
      d: Math.hypot(from.x - clamp(from.x, box.left, box.right), from.y - box.top),
    },
  ];
  return sides.reduce((a, b) => (b.d < a.d ? b : a)).end;
}

/** A callout's box and line: /Rect spans both (its appearance is clipped to it), /RD keeps the box. */
function writeCallout(doc: PdfDocument, annot: number, box: Rect, line: Point[], width: number) {
  const m = doc.m;
  const corners = [
    { x: box.left, y: box.bottom },
    { x: box.right, y: box.top },
  ];
  const outer = boundsOf([...line, ...corners], width * 4 + 4);
  writeAnnotRect(doc, annot, outer);
  m.EPDFAnnot_SetRectangleDifferences(
    annot,
    box.left - outer.left,
    box.bottom - outer.bottom,
    outer.right - box.right,
    outer.top - box.top,
  );
  const { ptr, count } = pointsToHeap(doc, line);
  m.EPDFAnnot_SetCalloutLine(annot, ptr, count);
  free(m, ptr);
}

/** Margins as /RD holds them here: left, bottom, right, top. */
type Margins = [number, number, number, number];

/** A FreeText's /RD: the box inside a /Rect widened for its callout line (zeros without one). */
export function rectDifferences(doc: PdfDocument, annot: number): Margins {
  const m = doc.m;
  return withAlloc(m, 16, (p) =>
    m.EPDFAnnot_GetRectangleDifferences(annot, p, p + 4, p + 8, p + 12)
      ? [readF32(m, p), readF32(m, p + 4), readF32(m, p + 8), readF32(m, p + 12)]
      : [0, 0, 0, 0],
  );
}

/** `rect` shrunk by `margins`, or grown with `sign` -1. */
function inset(rect: Rect, [left, bottom, right, top]: Margins, sign = 1): Rect {
  return {
    left: rect.left + sign * left,
    bottom: rect.bottom + sign * bottom,
    right: rect.right - sign * right,
    top: rect.top - sign * top,
  };
}

/** Run `fn` with an annotation handle by index, closing it afterwards. */
export function withAnnot<T>(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  fn: (annot: number) => T,
): T {
  const page = doc.page(pageIndex);
  const annot = doc.m.FPDFPage_GetAnnot(page, index);
  if (!annot) throw new PdfError('NOT_FOUND', `No annotation ${index} on page ${pageIndex + 1}`);
  try {
    return fn(annot);
  } finally {
    doc.m.FPDFPage_CloseAnnot(annot);
  }
}

export function readAnnotation(doc: PdfDocument, pageIndex: number, index: number): AnnotationInfo {
  const m = doc.m;
  return withAnnot(doc, pageIndex, index, (annot) => {
    const subtype = m.FPDFAnnot_GetSubtype(annot) as AnnotSubtype;
    const info: AnnotationInfo = {
      index,
      subtype,
      name: str(doc, annot, 'NM'),
      rect:
        subtype === ANNOT.FREETEXT
          ? inset(readAnnotRect(doc, annot), rectDifferences(doc, annot))
          : readAnnotRect(doc, annot),
      contents: str(doc, annot, 'Contents'),
      author: str(doc, annot, 'T'),
      subject: str(doc, annot, 'Subj'),
      modified: str(doc, annot, 'M'),
      created: str(doc, annot, 'CreationDate'),
      color: readColor(doc, annot, COLOR_STROKE),
      interiorColor: readColor(doc, annot, COLOR_INTERIOR),
      opacity: readOpacity(doc, annot),
      flags: m.FPDFAnnot_GetFlags(annot),
      strokeWidth: readStrokeWidth(doc, annot),
      hasAppearance: m.EPDFAnnot_HasAppearanceStream(annot, 0),
    };
    const irt = m.FPDFAnnot_GetLinkedAnnot(annot, 'IRT');
    if (irt) {
      info.inReplyTo = str(doc, irt, 'NM');
      m.FPDFPage_CloseAnnot(irt);
    }
    if (subtype === ANNOT.TEXT || subtype === ANNOT.STAMP) {
      const icon = str(doc, annot, 'Name');
      if (icon) info.iconName = icon;
    }
    if (
      [ANNOT.HIGHLIGHT, ANNOT.UNDERLINE, ANNOT.SQUIGGLY, ANNOT.STRIKEOUT].includes(subtype as 9)
    ) {
      const n = m.FPDFAnnot_CountAttachmentPoints(annot);
      const quads: Rect[] = [];
      withAlloc(m, 32, (q) => {
        for (let i = 0; i < n; i++) {
          if (!m.FPDFAnnot_GetAttachmentPoints(annot, i, q)) continue;
          const xs = [0, 2, 4, 6].map((k) => readF32(m, q + k * 4));
          const ys = [1, 3, 5, 7].map((k) => readF32(m, q + k * 4));
          quads.push({
            left: Math.min(...xs),
            bottom: Math.min(...ys),
            right: Math.max(...xs),
            top: Math.max(...ys),
          });
        }
      });
      info.quads = quads;
    }
    if (subtype === ANNOT.INK) {
      const paths: Point[][] = [];
      const count = m.FPDFAnnot_GetInkListCount(annot);
      for (let i = 0; i < count; i++) {
        const n = m.FPDFAnnot_GetInkListPath(annot, i, 0, 0);
        if (n <= 0) continue;
        withAlloc(m, n * 8, (buf) => {
          m.FPDFAnnot_GetInkListPath(annot, i, buf, n);
          paths.push(readPoints(doc, buf, n));
        });
      }
      info.ink = paths;
    }
    if (subtype === ANNOT.POLYGON || subtype === ANNOT.POLYLINE) {
      const n = m.FPDFAnnot_GetVertices(annot, 0, 0);
      if (n > 0) {
        withAlloc(m, n * 8, (buf) => {
          m.FPDFAnnot_GetVertices(annot, buf, n);
          info.vertices = readPoints(doc, buf, n);
        });
      }
    }
    if (subtype === ANNOT.LINE) {
      withAlloc(m, 16, (buf) => {
        if (m.FPDFAnnot_GetLine(annot, buf, buf + 8)) {
          info.line = [
            { x: readF32(m, buf), y: readF32(m, buf + 4) },
            { x: readF32(m, buf + 8), y: readF32(m, buf + 12) },
          ];
        }
      });
    }
    if (subtype === ANNOT.FREETEXT) {
      const da = defaultAppearance(doc, annot);
      if (da) info.fontSize = da.size;
      // /C fills a FreeText; without a stroke colour of its own the border takes the text's
      info.interiorColor = info.color;
      if (m.EPDFAnnot_GetCalloutLineCount(annot) > 0) info.callout = true;
      // an RG another program left in a plain text box's /DA is never drawn, so it is not reported
      info.color = (info.callout && freeTextStroke(doc, annot)) || da?.color || null;
    }
    return info;
  });
}

/** the kinds `readAnnotations` leaves out: fields, links and the windows of other marks */
const NOT_LISTED: ReadonlySet<number> = new Set([ANNOT.WIDGET, ANNOT.POPUP, ANNOT.LINK]);

/** Whether `readAnnotations` may find something, told without the slow load of the page. */
export function mayHaveAnnotations({ m, handle }: PdfDocument, pageIndex: number): boolean {
  for (let i = m.EPDFPage_GetAnnotCountRaw(handle, pageIndex) - 1; i >= 0; i--) {
    const annot = m.EPDFPage_GetAnnotRaw(handle, pageIndex, i);
    if (!annot) return true;
    const subtype = m.FPDFAnnot_GetSubtype(annot);
    m.FPDFPage_CloseAnnot(annot);
    if (!NOT_LISTED.has(subtype)) return true;
  }
  return false;
}

/** Every annotation on the page except widgets, popups and links (they have their own tools). */
export function readAnnotations(
  doc: PdfDocument,
  pageIndex: number,
  includeAll = false,
): AnnotationInfo[] {
  const page = doc.page(pageIndex);
  const n = doc.m.FPDFPage_GetAnnotCount(page);
  const out: AnnotationInfo[] = [];
  for (let i = 0; i < n; i++) {
    // an /Annots entry that is not an annotation dictionary has no handle: skip it,
    // keeping the others and their indices
    const probe = doc.m.FPDFPage_GetAnnot(page, i);
    if (!probe) continue;
    doc.m.FPDFPage_CloseAnnot(probe);
    const info = readAnnotation(doc, pageIndex, i);
    if (!includeAll && NOT_LISTED.has(info.subtype)) continue;
    out.push(info);
  }
  return out;
}

function applyBase(doc: PdfDocument, annot: number, spec: BaseSpec): void {
  const m = doc.m;
  setStr(doc, annot, 'NM', spec.name ?? newAnnotName());
  setStr(doc, annot, 'T', spec.author ?? '');
  setStr(doc, annot, 'Contents', spec.contents ?? '');
  if (spec.subject) setStr(doc, annot, 'Subj', spec.subject);
  const now = pdfDate();
  setStr(doc, annot, 'M', now);
  setStr(doc, annot, 'CreationDate', now);
  m.FPDFAnnot_SetFlags(annot, spec.flags ?? FLAG_PRINT);
  if (spec.opacity !== undefined)
    m.EPDFAnnot_SetOpacity(annot, Math.round(Math.max(0, Math.min(1, spec.opacity)) * 255));
}

function applyQuads(doc: PdfDocument, annot: number, quads: Rect[]): void {
  const m = doc.m;
  withAlloc(m, 32, (q) => {
    for (const r of quads) {
      // Quad order for text markup: upper-left, upper-right, lower-left, lower-right.
      const pts = [r.left, r.top, r.right, r.top, r.left, r.bottom, r.right, r.bottom];
      pts.forEach((v, k) => writeF32(m, q + k * 4, v));
      if (!m.FPDFAnnot_AppendAttachmentPoints(annot, q))
        throw new PdfError('INTERNAL', 'FPDFAnnot_AppendAttachmentPoints failed');
    }
  });
}

/** Built-in stamp look: rounded frame + bold text in the stamp colour. */
function buildTextStamp(
  doc: PdfDocument,
  pageIndex: number,
  annot: number,
  rect: Rect,
  text: string,
  color: RGB,
  font: Base14,
): void {
  const m = doc.m;
  const w = rect.right - rect.left;
  const h = rect.top - rect.bottom;
  const stroke: RGBA = { ...color, a: 255 };
  const frame = createRectObject(doc, rect.left + 1.5, rect.bottom + 1.5, w - 3, h - 3, {
    stroke,
    strokeWidth: 2,
  });
  if (!m.FPDFAnnot_AppendObject(annot, frame))
    throw new PdfError('INTERNAL', 'FPDFAnnot_AppendObject failed');
  // Size the text to fit the frame with some padding.
  let size = h * 0.55;
  let objects = createTextObjects(
    doc,
    text,
    { font, size, color: stroke },
    { x: 0, y: 0, anchor: 'left' },
  );
  if (objects.length) {
    const bounds = objectsBounds(doc, objects);
    const width = bounds.right - bounds.left;
    for (const obj of objects) m.FPDFPageObj_Destroy(obj);
    if (width > 0) size = Math.min(size, (size * (w - 16)) / width);
    objects = createTextObjects(
      doc,
      text,
      { font, size, color: stroke },
      { x: rect.left + w / 2, y: rect.bottom + h / 2, anchor: 'center', vertical: 'middle' },
    );
    for (const obj of objects)
      if (!m.FPDFAnnot_AppendObject(annot, obj))
        throw new PdfError('INTERNAL', 'FPDFAnnot_AppendObject failed');
  }
  void pageIndex;
}

/** Create an annotation on a page. Returns its index. */
export function createAnnotation(
  doc: PdfDocument,
  pageIndex: number,
  spec: AnnotationSpec,
): number {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const annot = m.EPDFPage_CreateAnnot(page, spec.subtype);
  if (!annot) throw new PdfError('INTERNAL', `Cannot create annotation of subtype ${spec.subtype}`);
  try {
    applyBase(doc, annot, spec);
    const width = spec.strokeWidth ?? 1;
    switch (spec.subtype) {
      case ANNOT.HIGHLIGHT:
      case ANNOT.UNDERLINE:
      case ANNOT.SQUIGGLY:
      case ANNOT.STRIKEOUT: {
        writeAnnotRect(doc, annot, unionRect(spec.quads));
        applyQuads(doc, annot, spec.quads);
        setColor(doc, annot, COLOR_STROKE, spec.color ?? { r: 255, g: 255, b: 0 });
        m.EPDFAnnot_GenerateAppearance(annot);
        break;
      }
      case ANNOT.TEXT: {
        // A sticky note keeps a fixed icon size regardless of the rect handed in.
        const r = spec.rect;
        writeAnnotRect(doc, annot, {
          left: r.left,
          bottom: r.top - 20,
          right: r.left + 20,
          top: r.top,
        });
        setStr(doc, annot, 'Name', spec.icon ?? 'Comment');
        setColor(doc, annot, COLOR_STROKE, spec.color ?? { r: 255, g: 210, b: 0 });
        m.EPDFAnnot_GenerateAppearance(annot);
        break;
      }
      case ANNOT.FREETEXT: {
        writeAnnotRect(doc, annot, spec.rect);
        m.EPDFAnnot_SetBorderStyle(annot, 1, width);
        setColor(doc, annot, COLOR_STROKE, spec.interiorColor ?? null);
        setColor(doc, annot, COLOR_INTERIOR, spec.interiorColor ?? null);
        const tc = spec.textColor ?? { r: 0, g: 0, b: 0 };
        m.EPDFAnnot_SetDefaultAppearance(
          annot,
          DA_FONT[spec.font ?? 'Helvetica'],
          spec.fontSize,
          tc.r,
          tc.g,
          tc.b,
        );
        setColor(doc, annot, COLOR_TEXT, tc);
        m.EPDFAnnot_SetTextAlignment(annot, spec.align ?? 0);
        if (spec.callout && spec.callout.length >= 2) {
          writeCallout(doc, annot, spec.rect, spec.callout, width);
          m.EPDFAnnot_SetIntent(annot, 'FreeTextCallout');
          m.EPDFAnnot_SetLineEndings(annot, LINE_ENDING.None, LINE_ENDING.OpenArrow);
        }
        drawFreeText(doc, pageIndex, annot, spec.color ?? null, true);
        break;
      }
      case ANNOT.SQUARE:
      case ANNOT.CIRCLE: {
        writeAnnotRect(doc, annot, spec.rect);
        m.EPDFAnnot_SetBorderStyle(annot, 1, width);
        setColor(doc, annot, COLOR_STROKE, spec.color ?? { r: 255, g: 0, b: 0 });
        setColor(doc, annot, COLOR_INTERIOR, spec.interiorColor ?? null);
        m.EPDFAnnot_GenerateAppearance(annot);
        break;
      }
      case ANNOT.LINE: {
        writeAnnotRect(doc, annot, boundsOf([spec.start, spec.end], width * 4 + 4));
        withAlloc(m, 16, (buf) => {
          writeF32(m, buf, spec.start.x);
          writeF32(m, buf + 4, spec.start.y);
          writeF32(m, buf + 8, spec.end.x);
          writeF32(m, buf + 12, spec.end.y);
          m.EPDFAnnot_SetLine(annot, buf, buf + 8);
        });
        m.EPDFAnnot_SetLineEndings(
          annot,
          spec.endings?.[0] ?? LINE_ENDING.None,
          spec.endings?.[1] ?? LINE_ENDING.None,
        );
        m.EPDFAnnot_SetBorderStyle(annot, 1, width);
        setColor(doc, annot, COLOR_STROKE, spec.color ?? { r: 255, g: 0, b: 0 });
        setColor(
          doc,
          annot,
          COLOR_INTERIOR,
          spec.interiorColor ?? spec.color ?? { r: 255, g: 0, b: 0 },
        );
        m.EPDFAnnot_GenerateAppearance(annot);
        break;
      }
      case ANNOT.POLYGON:
      case ANNOT.POLYLINE: {
        writeAnnotRect(doc, annot, boundsOf(spec.vertices, width * 4 + 4));
        const { ptr, count } = pointsToHeap(doc, spec.vertices);
        m.EPDFAnnot_SetVertices(annot, ptr, count);
        free(m, ptr);
        if (spec.subtype === ANNOT.POLYLINE) {
          m.EPDFAnnot_SetLineEndings(
            annot,
            spec.endings?.[0] ?? LINE_ENDING.None,
            spec.endings?.[1] ?? LINE_ENDING.None,
          );
        }
        m.EPDFAnnot_SetBorderStyle(annot, 1, width);
        setColor(doc, annot, COLOR_STROKE, spec.color ?? { r: 255, g: 0, b: 0 });
        setColor(doc, annot, COLOR_INTERIOR, spec.interiorColor ?? null);
        m.EPDFAnnot_GenerateAppearance(annot);
        break;
      }
      case ANNOT.INK: {
        const all = spec.paths.flat();
        if (all.length === 0)
          throw new PdfError('INVALID_ARGUMENT', 'Ink needs at least one point');
        writeAnnotRect(doc, annot, boundsOf(all, width + 2));
        for (const path of spec.paths) {
          if (!path.length) continue;
          const { ptr, count } = pointsToHeap(doc, path);
          const idx = m.FPDFAnnot_AddInkStroke(annot, ptr, count);
          free(m, ptr);
          if (idx < 0) throw new PdfError('INTERNAL', 'FPDFAnnot_AddInkStroke failed');
        }
        m.EPDFAnnot_SetBorderStyle(annot, 1, width);
        setColor(doc, annot, COLOR_STROKE, spec.color ?? { r: 0, g: 0, b: 0 });
        m.EPDFAnnot_GenerateAppearance(annot);
        break;
      }
      case ANNOT.STAMP: {
        writeAnnotRect(doc, annot, spec.rect);
        const r = spec.rect;
        if (spec.image) {
          const obj = createImageObject(
            doc,
            pageIndex,
            spec.image,
            r.left,
            r.bottom,
            r.right - r.left,
            r.top - r.bottom,
          );
          if (!m.FPDFAnnot_AppendObject(annot, obj))
            throw new PdfError('INTERNAL', 'FPDFAnnot_AppendObject failed');
          if (spec.name === undefined) setStr(doc, annot, 'Name', '#Image');
        } else {
          const text = spec.text ?? 'DRAFT';
          buildTextStamp(
            doc,
            pageIndex,
            annot,
            r,
            text,
            spec.stampColor ?? { r: 200, g: 0, b: 0 },
            spec.font ?? 'Helvetica-Bold',
          );
          setStr(doc, annot, 'Name', `#${text.replace(/\s+/g, '')}`);
        }
        break;
      }
      default:
        throw new PdfError(
          'UNSUPPORTED',
          `Unsupported annotation subtype ${(spec as { subtype: number }).subtype}`,
        );
    }
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

const XHTML = '<?xml version="1.0"?><body xmlns="http://www.w3.org/1999/xhtml">';

export function updateAnnotation(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
  patch: AnnotationPatch,
): void {
  const m = doc.m;
  withAnnot(doc, pageIndex, index, (annot) => {
    const subtype = m.FPDFAnnot_GetSubtype(annot);
    if (patch.contents !== undefined) {
      setStr(doc, annot, 'Contents', patch.contents);
      // the formatted copy of the text, which viewers show, would keep the old words
      const text = escapeText(patch.contents).replace(/\r\n?|\n/g, '</p><p>');
      if (m.FPDFAnnot_HasKey(annot, 'RC'))
        setStr(doc, annot, 'RC', `${XHTML}<p>${text}</p></body>`);
    }
    if (patch.author !== undefined) setStr(doc, annot, 'T', patch.author);
    if (patch.subject !== undefined) setStr(doc, annot, 'Subj', patch.subject);
    if (patch.flags !== undefined) m.FPDFAnnot_SetFlags(annot, patch.flags);
    const freeText = subtype === ANNOT.FREETEXT;
    // read before a new font size or text colour rewrites /DA
    const stroke =
      freeText && patch.color === undefined ? freeTextStroke(doc, annot) : (patch.color ?? null);
    setColor(doc, annot, COLOR_STROKE, freeText ? patch.interiorColor : patch.color);
    setColor(doc, annot, COLOR_INTERIOR, patch.interiorColor);
    if (patch.opacity !== undefined)
      m.EPDFAnnot_SetOpacity(annot, Math.round(Math.max(0, Math.min(1, patch.opacity)) * 255));
    if (patch.strokeWidth !== undefined) m.EPDFAnnot_SetBorderStyle(annot, 1, patch.strokeWidth);
    if (freeText && (patch.fontSize !== undefined || patch.textColor !== undefined)) {
      const cur = defaultAppearance(doc, annot);
      const font = cur?.font ?? DA_FONT.Helvetica;
      const size = patch.fontSize ?? cur?.size ?? 12;
      const c = patch.textColor ?? cur?.color ?? { r: 0, g: 0, b: 0 };
      m.EPDFAnnot_SetDefaultAppearance(
        annot,
        font < 0 ? DA_FONT.Helvetica : font,
        size,
        c.r,
        c.g,
        c.b,
      );
      setColor(doc, annot, COLOR_TEXT, c);
    }
    if (patch.translate) {
      const { dx, dy } = patch.translate;
      const cur = readAnnotRect(doc, annot);
      const moved = {
        left: cur.left + dx,
        bottom: cur.bottom + dy,
        right: cur.right + dx,
        top: cur.top + dy,
      };
      if (subtype === ANNOT.LINE) {
        withAlloc(m, 16, (buf) => {
          if (m.FPDFAnnot_GetLine(annot, buf, buf + 8)) {
            writeF32(m, buf, readF32(m, buf) + dx);
            writeF32(m, buf + 4, readF32(m, buf + 4) + dy);
            writeF32(m, buf + 8, readF32(m, buf + 8) + dx);
            writeF32(m, buf + 12, readF32(m, buf + 12) + dy);
            m.EPDFAnnot_SetLine(annot, buf, buf + 8);
          }
        });
      } else if (subtype === ANNOT.POLYGON || subtype === ANNOT.POLYLINE) {
        const n = m.FPDFAnnot_GetVertices(annot, 0, 0);
        if (n > 0) {
          withAlloc(m, n * 8, (buf) => {
            m.FPDFAnnot_GetVertices(annot, buf, n);
            const pts = readPoints(doc, buf, n).map((p) => ({ x: p.x + dx, y: p.y + dy }));
            pts.forEach((p, i) => {
              writeF32(m, buf + i * 8, p.x);
              writeF32(m, buf + i * 8 + 4, p.y);
            });
            m.EPDFAnnot_SetVertices(annot, buf, n);
          });
        }
      } else if (subtype === ANNOT.INK) {
        const count = m.FPDFAnnot_GetInkListCount(annot);
        const paths: Point[][] = [];
        for (let i = 0; i < count; i++) {
          const n = m.FPDFAnnot_GetInkListPath(annot, i, 0, 0);
          if (n <= 0) continue;
          withAlloc(m, n * 8, (buf) => {
            m.FPDFAnnot_GetInkListPath(annot, i, buf, n);
            paths.push(readPoints(doc, buf, n).map((p) => ({ x: p.x + dx, y: p.y + dy })));
          });
        }
        m.FPDFAnnot_RemoveInkList(annot);
        for (const path of paths) {
          const { ptr, count: c } = pointsToHeap(doc, path);
          m.FPDFAnnot_AddInkStroke(annot, ptr, c);
          free(m, ptr);
        }
      } else if (subtype === ANNOT.STAMP) {
        withAlloc(m, 16, (p) => {
          writeF32(m, p, moved.left);
          writeF32(m, p + 4, moved.bottom);
          writeF32(m, p + 8, moved.right);
          writeF32(m, p + 12, moved.top);
          m.EPDFAnnot_UpdateAppearanceToRect(annot, p);
        });
      } else if (subtype === ANNOT.FREETEXT) {
        const n = m.EPDFAnnot_GetCalloutLineCount(annot);
        if (n > 0) {
          withAlloc(m, n * 8, (buf) => {
            m.EPDFAnnot_GetCalloutLine(annot, buf, n);
            readPoints(doc, buf, n).forEach((p, i) => {
              writeF32(m, buf + i * 8, p.x + dx);
              writeF32(m, buf + i * 8 + 4, p.y + dy);
            });
            m.EPDFAnnot_SetCalloutLine(annot, buf, n);
          });
        }
      }
      writeAnnotRect(doc, annot, moved);
    }
    if (patch.rect) {
      if (subtype === ANNOT.STAMP || subtype === ANNOT.INK || subtype === ANNOT.TEXT) {
        // Appearance streams are re-mapped to the new rectangle.
        withAlloc(m, 16, (p) => {
          writeF32(m, p, patch.rect!.left);
          writeF32(m, p + 4, patch.rect!.bottom);
          writeF32(m, p + 8, patch.rect!.right);
          writeF32(m, p + 12, patch.rect!.top);
          m.EPDFAnnot_UpdateAppearanceToRect(annot, p);
        });
      }
      const lines = freeText ? m.EPDFAnnot_GetCalloutLineCount(annot) : 0;
      if (lines >= 2) {
        // the line keeps its tip and meets the resized box again (pdf-agent.md, markup)
        const line = withAlloc(m, lines * 8, (buf) => {
          m.EPDFAnnot_GetCalloutLine(annot, buf, lines);
          return readPoints(doc, buf, lines);
        });
        // an elbow the box grew over goes: the line would run through the text
        const box = patch.rect;
        const elbows = line
          .slice(1, -1)
          .filter((p) => p.x < box.left || p.x > box.right || p.y < box.bottom || p.y > box.top);
        const from = elbows.at(-1) ?? line[0]!;
        const next = [line[0]!, ...elbows, calloutEnd(box, from)];
        writeCallout(doc, annot, box, next, readStrokeWidth(doc, annot));
      } else
        writeAnnotRect(
          doc,
          annot,
          freeText ? inset(patch.rect, rectDifferences(doc, annot), -1) : patch.rect,
        );
    }
    setStr(doc, annot, 'M', pdfDate());
    if (freeText) drawFreeText(doc, pageIndex, annot, stroke, patch.contents !== undefined);
    else if (subtype !== ANNOT.STAMP) m.EPDFAnnot_GenerateAppearance(annot);
  });
}

/** Snapshot real /IRT relationships before any index-changing deletion. */
function annotationParents(doc: PdfDocument, pageIndex: number): number[] {
  const page = doc.page(pageIndex);
  const count = doc.m.FPDFPage_GetAnnotCount(page);
  return Array.from({ length: count }, (_, index) =>
    withAnnot(doc, pageIndex, index, (annot) => {
      const parent = doc.m.FPDFAnnot_GetLinkedAnnot(annot, 'IRT');
      if (!parent) return -1;
      try {
        return doc.m.FPDFPage_GetAnnotIndex(page, parent);
      } finally {
        doc.m.FPDFPage_CloseAnnot(parent);
      }
    }),
  );
}

/** Name an imported thread inside its current undoable operation, never while reading. */
export function ensureAnnotationThreadNames(
  doc: PdfDocument,
  pageIndex: number,
  index: number,
): string {
  const parents = annotationParents(doc, pageIndex);
  if (!Number.isInteger(index) || index < 0 || index >= parents.length)
    throw new PdfError('NOT_FOUND', `No annotation ${index}`);
  const connected = new Set([index]);
  const queue = [index];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const current = queue[cursor]!;
    const neighbors = [
      parents[current]!,
      ...parents.flatMap((parent, child) => (parent === current ? [child] : [])),
    ];
    for (const neighbor of neighbors) {
      if (neighbor < 0 || connected.has(neighbor)) continue;
      connected.add(neighbor);
      queue.push(neighbor);
    }
  }
  const names = parents.map((_, item) =>
    withAnnot(doc, pageIndex, item, (annot) => str(doc, annot, 'NM')),
  );
  const used = new Set(names.filter(Boolean));
  for (const item of connected) {
    if (names[item]) continue;
    let name = newAnnotName();
    while (used.has(name)) name = newAnnotName();
    withAnnot(doc, pageIndex, item, (annot) => setStr(doc, annot, 'NM', name));
    names[item] = name;
    used.add(name);
  }
  return names[index]!;
}

export function deleteAnnotation(doc: PdfDocument, pageIndex: number, index: number): void {
  const page = doc.page(pageIndex);
  const parents = annotationParents(doc, pageIndex);
  if (!Number.isInteger(index) || index < 0 || index >= parents.length)
    throw new PdfError('NOT_FOUND', `No annotation ${index}`);
  const descendants = new Set([index]);
  const queue = [index];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const parent = queue[cursor]!;
    parents.forEach((linkedParent, child) => {
      if (linkedParent !== parent || descendants.has(child)) return;
      descendants.add(child);
      queue.push(child);
    });
  }
  // Descending indices preserve every target while the array shrinks.
  for (const item of [...descendants].sort((a, b) => b - a)) {
    if (!doc.m.FPDFPage_RemoveAnnot(page, item))
      throw new PdfError('NOT_FOUND', `No annotation ${item}`);
  }
}

/** A reply is a hidden note bound to its parent through /IRT. */
export function addReply(
  doc: PdfDocument,
  pageIndex: number,
  parentIndex: number,
  contents: string,
  author = '',
): number {
  ensureAnnotationThreadNames(doc, pageIndex, parentIndex);
  const m = doc.m;
  const page = doc.page(pageIndex);
  const parentRect = withAnnot(doc, pageIndex, parentIndex, (a) => readAnnotRect(doc, a));
  const annot = m.EPDFPage_CreateAnnot(page, ANNOT.TEXT);
  if (!annot) throw new PdfError('INTERNAL', 'Cannot create reply');
  try {
    applyBase(doc, annot, { contents, author, flags: FLAG_PRINT | FLAG_HIDDEN });
    writeAnnotRect(doc, annot, {
      left: parentRect.left,
      bottom: parentRect.top - 20,
      right: parentRect.left + 20,
      top: parentRect.top,
    });
    setStr(doc, annot, 'Name', 'Comment');
    const parent = m.FPDFPage_GetAnnot(page, parentIndex);
    try {
      if (!m.EPDFAnnot_SetLinkedAnnot(annot, 'IRT', parent))
        throw new PdfError('INTERNAL', 'Cannot link reply');
      m.EPDFAnnot_SetReplyType(annot, 1);
    } finally {
      m.FPDFPage_CloseAnnot(parent);
    }
    return m.FPDFPage_GetAnnotIndex(page, annot);
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

/** Bake annotation appearances into the page content (form fields included). */
export function flattenPage(doc: PdfDocument, pageIndex: number, forPrint = false): void {
  const page = doc.page(pageIndex);
  doc.m.FPDFPage_Flatten(page, forPrint ? 1 : 0);
  doc.releasePage(pageIndex);
}
