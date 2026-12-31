// SPDX-License-Identifier: Apache-2.0
/** What a page draws, as Translate document needs it (docs/spec/translate-document.md, PDFs). */
import { markNames } from '../pdfium/decoration-groups';
import type { PdfDocument } from '../pdfium/document';
import { readLinks, type Rect } from '../pdfium/links';
import { readF32, readF64, readU32, readUtf8, withAlloc } from '../pdfium/memory';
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
  /** text objects PDFium tells no letters of: spaces, and a text drawn twice */
  silent: { object: number; box: Rect }[];
  /** those of the objects that are in a form, which other pages may draw too */
  nested: Set<number>;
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

function readRules(doc: PdfDocument, { object, toPage }: Drawn): Drawing['rules'] {
  const m = doc.m;
  const [a, b, c, d, e, f] = compose(toPage, matrix(doc, object));
  let from: [number, number] | undefined;
  let start: [number, number] | undefined;
  const rules: Drawing['rules'] = [];
  for (const segment of listOf(m.FPDFPath_CountSegments(object), (i) =>
    m.FPDFPath_GetPathSegment(object, i),
  )) {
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

/**
 * The page read anew without its marks, as an /ActualText hides the letters it stands for.
 * Invisible and clipping text is left out, and so is what lies outside the page.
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
      silent: [],
      nested: new Set(drawn.flatMap(({ form }, i) => (form ? [i] : []))),
      page: shown,
    };
    const looks = new Map<number, { index: number; look: Look }>();
    for (const [i, each] of drawn.entries()) {
      const { object, toPage } = each;
      if (hidden.has(object)) continue;
      const type = m.FPDFPageObj_GetType(object);
      if (type === FPDF_PAGEOBJ_TEXT) {
        const mode = m.FPDFTextObj_GetTextRenderMode(object);
        if (mode < 3) looks.set(object, { index: i, look: lookOf(doc, object) });
      } else if (type === FPDF_PAGEOBJ_IMAGE || type === FPDF_PAGEOBJ_PATH) {
        const box = placed(toPage, objectBounds(doc, object));
        if (type === FPDF_PAGEOBJ_IMAGE) drawing.pictures.push(box);
        else if (box.top - box.bottom < 3 && box.right - box.left > 2)
          drawing.dashes.push({ object: i, box });
        if (type === FPDF_PAGEOBJ_PATH && drawing.rules.length < MAX_RULES)
          drawing.rules.push(...readRules(doc, each));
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
        const size = m.FPDFText_GetFontSize(textPage, i) * (Math.abs(a * d - b * c) / Math.hypot(a, b));
        // mirrored, or beside the page
        if (!(size > 0.5) || a * d < b * c) continue;
        if (x < shown.left - size || x > shown.right || y < shown.bottom - size || y > shown.top)
          continue;
        const angle = Math.round((Math.atan2(b, a) * 180) / Math.PI);
        m.FPDFText_GetLooseCharBox(textPage, i, p);
        const [left, top, right, bottom] = [0, 4, 8, 12].map((at) => readF32(m, p + at)) as Matrix;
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
