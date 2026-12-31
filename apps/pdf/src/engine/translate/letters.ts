// SPDX-License-Identifier: Apache-2.0
/** What a page draws, as Translate document needs it (docs/spec/translate-document.md, PDFs). */
import { boundsOf } from '../pdfium/annot-geometry';
import { ANNOT } from '../pdfium/annots';
import { markNames } from '../pdfium/decoration-groups';
import type { PdfDocument } from '../pdfium/document';
import { readAnnotRect, readLinks, type Rect } from '../pdfium/links';
import { readBytes, readF32, readF64, readU32, readUtf8, withAlloc } from '../pdfium/memory';
import { objectBounds } from '../pdfium/objects';
import { compose, IDENTITY, matrix, placed, type Matrix } from '../pdfium/page-images';
import { visibleBox } from '../pdfium/pages';
import {
  FPDF_PAGEOBJ_IMAGE,
  FPDF_PAGEOBJ_PATH,
  FPDF_PAGEOBJ_TEXT,
  listOf,
  objectsOf,
  partsOf,
} from '../pdfium/text';

export type Face = 'sans' | 'serif' | 'mono';

export interface Look {
  face: Face;
  bold: boolean;
  italic: boolean;
  /** red, green, blue and opacity, 0 to 255 */
  color: readonly [number, number, number, number];
}

export interface Letter {
  /** '' when the font does not say which letter it draws */
  text: string;
  /** its start on the baseline, on the page */
  x: number;
  y: number;
  /** how far it goes along the baseline */
  advance: number;
  size: number;
  /** of the baseline, in degrees */
  angle: number;
  /** by its place in `drawnObjects` */
  object: number;
  look: Look;
  /** a space stands before it in the text's own order */
  space: boolean;
  link?: number;
}

export interface Drawing {
  letters: Letter[];
  /** straight lines and the edges of boxes: x, y, x, y */
  rules: (readonly [number, number, number, number])[];
  /** lines so short and thin that they may stand under a word */
  dashes: { object: number; box: Rect }[];
  pictures: Rect[];
  /** the boxes of form fields */
  fields: Rect[];
  /** text objects PDFium tells no letters of: spaces, and a text drawn twice */
  silent: { object: number; box: Rect }[];
  /** the form of each object that is in one, which other pages may draw too */
  nested: Map<number, number>;
  /** what of the page is shown */
  page: Rect;
}

export interface Drawn {
  object: number;
  /** the form it is in, or 0 */
  form: number;
  toPage: Matrix;
}

const MAX_DEPTH = 4;
const MAX_RULES = 20_000;
const LINE = 0;
const MOVE = 2;
const BOLD = /bold|black|heavy|demi/i;
const ITALIC = /italic|oblique|slanted/i;
const MONO = /mono|courier|consol|menlo|code/i;
const SERIF =
  /serif|times|georgia|garamond|roman|minion|cambria|palatino|bookman|century|caslon|song|ming|mincho|^cm(?!ss|tt)/i;

/** Every object of a loaded page, a form's own after it: the same order each time it is loaded. */
export function drawnObjects(doc: PdfDocument, page: number): Drawn[] {
  const walk = (objects: number[], form: number, toPage: Matrix, depth: number): Drawn[] =>
    objects.flatMap((object) => {
      const own = { object, form, toPage };
      const parts = depth < MAX_DEPTH ? partsOf(doc, object) : [];
      if (!parts.length) return [own];
      return [own, ...walk(parts, object, compose(toPage, matrix(doc, object)), depth + 1)];
    });
  return walk(objectsOf(doc, page), 0, IDENTITY, 0);
}

function lookOf(doc: PdfDocument, object: number): Look {
  const m = doc.m;
  const font = m.FPDFTextObj_GetFont(object);
  const name = readUtf8(m, (buf, len) => m.FPDFFont_GetBaseFontName(font, buf, len));
  const flags = m.FPDFFont_GetFlags(font);
  const serif = SERIF.test(name.replace(/sans.?serif/i, '')) || (flags & 2 && !/sans/i.test(name));
  const color = withAlloc(m, 16, (p) =>
    m.FPDFPageObj_GetFillColor(object, p, p + 4, p + 8, p + 12)
      ? ([0, 4, 8, 12].map((at) => readU32(m, p + at)) as [number, number, number, number])
      : ([0, 0, 0, 255] as const),
  );
  return {
    face: MONO.test(name) || flags & 1 ? 'mono' : serif ? 'serif' : 'sans',
    // mode 2 also draws the outline: how programs make a bold of a font that has none
    bold: BOLD.test(name) || !!(flags & 0x40000) || m.FPDFTextObj_GetTextRenderMode(object) === 2,
    italic: ITALIC.test(name) || !!(flags & 64),
    color,
  };
}

/** The straight lines of a path, on the page. */
function edgesOf(doc: PdfDocument, segments: number[], toPage: Matrix): Drawing['rules'] {
  const m = doc.m;
  const [a, b, c, d, e, f] = toPage;
  let from: [number, number] | undefined;
  let start: [number, number] | undefined;
  const rules: Drawing['rules'] = [];
  for (const segment of segments) {
    const to = withAlloc(m, 8, (p): [number, number] => {
      m.FPDFPathSegment_GetPoint(segment, p, p + 4);
      const [x, y] = [readF32(m, p), readF32(m, p + 4)];
      return [a * x + c * y + e, b * x + d * y + f];
    });
    const type = m.FPDFPathSegment_GetType(segment);
    if (type === LINE && from) rules.push([...from, ...to]);
    else if (type === MOVE) start = to;
    if (m.FPDFPathSegment_GetClose(segment) && start) rules.push([...to, ...start]);
    from = to;
  }
  return rules;
}

/** The upright box that `edges` draw, if they draw nothing else. */
function boxIn(edges: Drawing['rules']): Rect | null {
  if (edges.length < 3 || edges.length > 5) return null;
  const points = edges.flatMap(([x1, y1, x2, y2]) => [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ]);
  const { left, bottom, right, top } = boundsOf(points);
  const at = (value: number, ...sides: number[]) =>
    sides.some((side) => Math.abs(value - side) < 0.1);
  return points.every(({ x, y }) => at(x, left, right) && at(y, bottom, top))
    ? { left, bottom, right, top }
    : null;
}

/** What a filled box or a picture may hide of what was drawn before it; null for all others. */
function coverOf(doc: PdfDocument, { object, form, toPage }: Drawn, box: Rect | null): Rect | null {
  const m = doc.m;
  if (!box || [object, form].some((each) => each && m.FPDFPageObj_HasTransparency(each)))
    return null;
  const clip = m.FPDFPageObj_GetClipPath(object);
  let shown = box;
  for (let k = 0, count = clip ? m.FPDFClipPath_CountPaths(clip) : 0; k < count; k++) {
    const segments = listOf(m.FPDFClipPath_CountPathSegments(clip, k), (i) =>
      m.FPDFClipPath_GetPathSegment(clip, k, i),
    );
    const edge = boxIn(edgesOf(doc, segments, toPage));
    if (!edge) return null;
    shown = {
      left: Math.max(shown.left, edge.left),
      bottom: Math.max(shown.bottom, edge.bottom),
      right: Math.min(shown.right, edge.right),
      top: Math.min(shown.top, edge.top),
    };
  }
  return shown;
}

const isFilled = ({ m }: PdfDocument, path: number) =>
  withAlloc(m, 8, (p) => m.FPDFPath_GetDrawMode(path, p, p + 4) && readU32(m, p) > 0);

const SAMPLES = [0.1, 0.3, 0.5, 0.7, 0.9];
/** Whether a picture lets nothing through: only its pixels tell of a mask. */
function isOpaque({ m, handle }: PdfDocument, page: number, picture: number): boolean {
  const bitmap = m.FPDFImageObj_GetRenderedBitmap(handle, page, picture);
  if (!bitmap) return false;
  // the formats without an opacity come before BGRA, 4
  if (m.FPDFBitmap_GetFormat(bitmap) < 4) {
    m.FPDFBitmap_Destroy(bitmap);
    return true;
  }
  const [width, height] = [m.FPDFBitmap_GetWidth(bitmap), m.FPDFBitmap_GetHeight(bitmap)];
  const [start, stride] = [m.FPDFBitmap_GetBuffer(bitmap), m.FPDFBitmap_GetStride(bitmap)];
  const opaque = SAMPLES.every((y) =>
    SAMPLES.every((x) => {
      const at = start + stride * Math.floor(y * height) + 4 * Math.floor(x * width);
      return readBytes(m, at + 3, 1)[0] === 255;
    }),
  );
  m.FPDFBitmap_Destroy(bitmap);
  return opaque;
}

function fieldsOf(doc: PdfDocument, index: number): Rect[] {
  const m = doc.m;
  const page = doc.page(index);
  return listOf(m.FPDFPage_GetAnnotCount(page), (i) => m.FPDFPage_GetAnnot(page, i)).flatMap(
    (annot) => {
      if (!annot) return [];
      const isField = m.FPDFAnnot_GetSubtype(annot) === ANNOT.WIDGET;
      const box = readAnnotRect(doc, annot);
      m.FPDFPage_CloseAnnot(annot);
      return isField ? [box] : [];
    },
  );
}

/**
 * The page read anew without its marks, as an /ActualText hides the letters it stands for.
 * Invisible and clipping text is left out, and so is what lies outside the page or is painted
 * over: whited-out text is nobody's to send or to show again.
 */
export function readDrawing(doc: PdfDocument, index: number): Drawing {
  const m = doc.m;
  const links = readLinks(doc, index);
  const page = m.FPDF_LoadPage(doc.handle, index);
  const drawn = drawnObjects(doc, page);
  const hidden = new Set<number>();
  for (const { object, form } of drawn) {
    // a layer may be switched off
    if (hidden.has(form) || markNames(doc, object).includes('OC')) hidden.add(object);
    while (m.FPDFPageObj_RemoveMark(object, m.FPDFPageObj_GetMark(object, 0)));
  }
  const textPage = m.FPDFText_LoadPage(page);
  try {
    const shown = visibleBox(doc, index);
    const drawing: Drawing = {
      letters: [],
      rules: [],
      dashes: [],
      pictures: [],
      fields: fieldsOf(doc, index),
      silent: [],
      nested: new Map(),
      page: shown,
    };
    const looks = new Map<number, { index: number; look: Look }>();
    const covers: { index: number; box: Rect; picture?: number; opaque?: boolean }[] = [];
    const places = new Map(drawn.map(({ object }, i) => [object, i]));
    for (const [i, each] of drawn.entries()) {
      const { object, form, toPage } = each;
      if (form) drawing.nested.set(i, places.get(form)!);
      if (hidden.has(object)) continue;
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_TEXT) {
        const mode = m.FPDFTextObj_GetTextRenderMode(object);
        if (mode < 3) looks.set(object, { index: i, look: lookOf(doc, object) });
      } else if (type === FPDF_PAGEOBJ_IMAGE || type === FPDF_PAGEOBJ_PATH) {
        const box = placed(toPage, objectBounds(doc, object));
        let cover: Rect | null = null;
        if (type === FPDF_PAGEOBJ_IMAGE) {
          drawing.pictures.push(box);
          cover = coverOf(doc, each, box);
        } else {
          if (box.top - box.bottom < 3 && box.right - box.left > 2)
            drawing.dashes.push({ object: i, box });
          if (drawing.rules.length < MAX_RULES) {
            const segments = listOf(m.FPDFPath_CountSegments(object), (k) =>
              m.FPDFPath_GetPathSegment(object, k),
            );
            const edges = edgesOf(doc, segments, compose(toPage, matrix(doc, object)));
            drawing.rules.push(...edges);
            if (isFilled(doc, object)) cover = coverOf(doc, each, boxIn(edges));
          }
        }
        if (cover)
          covers.push({
            index: i,
            box: cover,
            ...(type === FPDF_PAGEOBJ_IMAGE ? { picture: object } : {}),
          });
      }
    }
    const read = new Set<number>();
    withAlloc(m, 32, (p) => {
      let space = false;
      for (let i = 0, count = m.FPDFText_CountChars(textPage); i < count; i++) {
        const code = m.FPDFText_GetUnicode(textPage, i);
        const object = m.FPDFText_GetTextObject(textPage, i);
        const known = looks.get(object);
        // PDFium tells a hyphen at a line's end as 2
        const told = code === 2 ? '-' : code && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        // the shapes of Arabic letters and the joined Latin ones have codes of their own
        const text = /[\ufb00-\ufdff\ufe70-\ufefc]/.test(told) ? told.normalize('NFKC') : told;
        if (text && !text.trim()) {
          space = true;
          continue;
        }
        if (!known) continue;
        read.add(object);
        // a joiner shows nothing
        if (text !== '\u00ad' && /^\p{Default_Ignorable_Code_Point}$/u.test(text)) continue;
        m.FPDFText_GetMatrix(textPage, i, p);
        const [a, b, c, d] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Matrix;
        m.FPDFText_GetCharOrigin(textPage, i, p, p + 8);
        const [x, y] = [readF64(m, p), readF64(m, p + 8)];
        const size =
          m.FPDFText_GetFontSize(textPage, i) * (Math.abs(a * d - b * c) / Math.hypot(a, b));
        // mirrored, or beside the page
        if (!(size > 0.5) || a * d < b * c) continue;
        if (x < shown.left - size || x > shown.right || y < shown.bottom - size || y > shown.top)
          continue;
        const angle = Math.round((Math.atan2(b, a) * 180) / Math.PI);
        m.FPDFText_GetLooseCharBox(textPage, i, p);
        const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Matrix;
        const [u, v] = [(left + right) / 2, (top + bottom) / 2];
        const isHidden = covers.some(
          (cover) =>
            cover.index > known.index &&
            u > cover.box.left &&
            u < cover.box.right &&
            v > cover.box.bottom &&
            v < cover.box.top &&
            (cover.opaque ??= cover.picture === undefined || isOpaque(doc, page, cover.picture)),
        );
        if (isHidden) continue;
        const across = angle % 180 === 0;
        const advance = angle % 90 ? 0 : across ? right - left : top - bottom;
        const middle = { x: across ? (left + right) / 2 : x, y: y + (across ? size / 4 : 0) };
        const link = links.findIndex(
          ({ rect }) =>
            middle.x >= rect.left &&
            middle.x <= rect.right &&
            middle.y >= rect.bottom &&
            middle.y <= rect.top,
        );
        drawing.letters.push({
          text: /[\p{Cc}\p{Co}\p{Cn}\ufffd]/u.test(text) ? '' : text,
          x,
          y,
          advance: Math.max(0, advance),
          size,
          angle: angle === -180 ? 180 : angle,
          object: known.index,
          look: known.look,
          space,
          ...(link >= 0 ? { link } : {}),
        });
        space = false;
      }
    });
    for (const [object, { index: at }] of looks)
      if (!read.has(object))
        drawing.silent.push({
          object: at,
          box: placed(drawn[at]!.toPage, objectBounds(doc, object)),
        });
    return drawing;
  } finally {
    m.FPDFText_ClosePage(textPage);
    m.FPDF_ClosePage(page);
  }
}
