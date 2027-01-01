// SPDX-License-Identifier: Apache-2.0
/**
 * Draws the text of a field or a text box PDFium has no font for (docs/spec/editors/pdf.md,
 * Text in any script): PDFium's own appearance keeps its frame, fill and colours, and only the
 * text in it is laid out here. Where that text starts is read from what PDFium draws for `0`,
 * so alignment, comb cells and values a field inherits are PDFium's.
 */
import { PdfError } from '../errors';
import { FallbackFontError } from '../fonts/fallback';
import { EmbeddedText, prepareText, visualOrder } from '../fonts/embedded-text';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { RawPdf } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import { ANNOT, readOpacity, rectDifferences } from './annots';
import { createBlankDocument } from './create';
import { PdfDocument } from './document';
import { redrawFields } from './forms';
import { readAnnotRect } from './links';
import { readF32, withAlloc, writeF32 } from './memory';
import { appearanceOf, type UndrawnText } from './undrawn-text';

/** PDFium's text metrics, in the font size: the first baseline, the leading, the centring. */
const ASCENT = 0.945;
const LEADING = 1.169;
const CENTRE = 0.3605;
const ZERO = 0.556;
/** The sizes PDFium tries for an automatic one. */
const SIZES = [
  144, 130, 120, 110, 100, 90, 80, 70, 60, 55, 50, 45, 40, 35, 30, 25, 20, 18, 14, 12, 10, 9, 8, 6,
  4,
];
const TEXT = /^BT$[\s\S]*?^ET$/m;
/** A list's row, after the bar behind it when it is selected. */
const ROW = /(?:( re f)\nQ\n)?^BT$[\s\S]*?^ET$/gm;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

const lettersOf = (text: string) => [...graphemes.segment(text)].length;

/** Where `line` may break: after a word with what follows it, an opening bracket before one. */
function wordStarts(line: string): number[] {
  const opens = /[\p{Ps}\p{Pi}]$/u;
  let before = '';
  return [...words.segment(line)].flatMap(({ segment, index, isWordLike }) => {
    const breaks = !opens.test(before) && (isWordLike || opens.test(segment));
    before = segment;
    return breaks || !index ? [index] : [];
  });
}

interface Span {
  line: string;
  start: number;
  end: number;
  width: number;
}

/** `text` in lines at most `width` wide (at size 1). */
export function wrap(
  fonts: { line(text: string, start: number, end: number): { width: number } },
  text: string,
  width: number,
): Span[] {
  return text.split(/\r\n?|\n/).flatMap((line) => {
    const ink = (start: number, end: number) =>
      fonts.line(line, start, start + line.slice(start, end).trimEnd().length).width;
    const spans = (starts: number[], to = line.length) =>
      starts.map((start, i) => [start, starts[i + 1] ?? to] as const);
    const pieces = spans(wordStarts(line)).flatMap(([start, end]) =>
      ink(start, end) <= width
        ? [[start, end] as const]
        : spans(
            [...graphemes.segment(line.slice(start, end))].map((g) => start + g.index),
            end,
          ),
    );
    const out: Span[] = [];
    // the pen after the line's last piece, with the space that ends it
    let at = 0;
    for (const [start, end] of pieces) {
      const last = out.at(-1);
      const inked = ink(start, end);
      const inkEnd = start + line.slice(start, end).trimEnd().length;
      if (last && at + inked <= width) Object.assign(last, { end: inkEnd, width: at + inked });
      else {
        out.push({ line, start, end: inkEnd, width: inked });
        at = 0;
      }
      at += fonts.line(line, start, end).width;
    }
    return out.length ? out : [{ line, start: 0, end: 0, width: 0 }];
  });
}

interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  size: number;
  /** Where PDFium starts each `0`. */
  zeros: { x: number; y: number }[];
}

/** The appearance's own box, and the matrix that turns it: a rotated field is drawn upright. */
function boxOf(doc: PdfDocument, annot: number): { box: number[]; matrix: number[] | null } {
  const m = doc.m;
  const { left, bottom, right, top } = readAnnotRect(doc, annot);
  if (m.FPDFAnnot_GetSubtype(annot) !== ANNOT.WIDGET)
    return { box: [left, bottom, right, top], matrix: null };
  const matrix = withAlloc(m, 24, (ptr) =>
    m.EPDFAnnot_GetAPMatrix(annot, 0, ptr)
      ? Array.from({ length: 6 }, (_, i) => readF32(m, ptr + 4 * i))
      : null,
  );
  const size = [right - left, top - bottom];
  return { box: [0, 0, ...(matrix && Math.abs(matrix[0]!) < 0.5 ? size.reverse() : size)], matrix };
}

function plainBox(doc: PdfDocument, annot: number): number[] {
  const [x, y, right, top] = boxOf(doc, annot).box as [number, number, number, number];
  const [l, b, r, t] = rectDifferences(doc, annot);
  return [x + l, y + b, right - r - x - l, top - t - y - b];
}

/** Where PDFium placed the text it drew. */
function readFrame(doc: PdfDocument, annot: number, appearance: string): Frame {
  const at = appearance.search(/^BT$/m);
  // the box it clips the text to, or for a text box the inside of the border; a text box
  // without a border or a fill has only its rectangle
  const boxes = /(\S+) (\S+) (\S+) (\S+) re\s+(?:W|f)/g;
  const [x, y, w, h] = ([...appearance.slice(0, at).matchAll(boxes)].at(-1)?.slice(1).map(Number) ??
    plainBox(doc, annot)) as [number, number, number, number];
  const zeros: Frame['zeros'] = [];
  let pen = { x: 0, y: 0 };
  for (const [token, dx, dy] of appearance.slice(at).matchAll(/(\S+) (\S+) Td|\) Tj/g)) {
    if (token === ') Tj') zeros.push(pen);
    else pen = { x: pen.x + Number(dx), y: pen.y + Number(dy) };
  }
  const size = Number(/(\S+) Tf\b/.exec(appearance.slice(at))?.[1]) || 12;
  // a field whose font the file lacks: PDFium draws nothing at all in it
  if (!zeros.length) zeros.push({ x: x + 1, y: y + h / 2 - CENTRE * size });
  return { left: x, right: x + w, top: y + h, bottom: y, size, zeros };
}

/** The text placed line by line: its font size, and the start of each line. */
function layOut(
  fonts: EmbeddedText,
  text: string,
  { layout, size: fixedSize }: Exclude<UndrawnText, { layout: 'stamp' }>,
  frame: Frame,
): string[] {
  const { left, right, top, bottom, zeros } = frame;
  const zero = zeros[0]!;
  let { size } = frame;
  const place = (line: string, x: number, y: number, start?: number, end?: number) =>
    `1 0 0 1 ${x.toFixed(3)} ${y.toFixed(3)} Tm ${fonts.line(line, start, end).show(String(size))}`;
  if (layout === 'comb' && (zeros.length > 1 || lettersOf(text) === 1))
    return visualOrder(text).map((letter, i) => {
      // past the last cell, as PDFium leaves out what is longer than the field
      const { x, y } = zeros[i] ?? { x: right, y: zero.y };
      return place(letter, x + ((ZERO - fonts.line(letter).width) * size) / 2, y);
    });
  const room = right - left - 2;
  // PDFium's own alignment, from where its `0` is
  const before = zero.x - left;
  const after = right - zero.x - ZERO * size;
  const align = Math.abs(after - before) < size / 2 ? 0.5 : before < after ? 0 : 1;
  const fit = (at: number): Span[] =>
    layout === 'lines'
      ? wrap(fonts, text, room / at)
      : [{ line: text, start: 0, end: text.length, width: fonts.line(text).width }];
  let lines = fit(size);
  if (!fixedSize)
    for (const smaller of SIZES.filter((step) => step <= frame.size)) {
      size = smaller;
      lines = fit(size);
      const high = layout === 'lines' ? lines.length * LEADING * size : 0;
      if (high <= top - bottom && lines.every((line) => line.width * size <= room)) break;
    }
  const first = layout === 'lines' ? top - ASCENT * size : zero.y + CENTRE * (frame.size - size);
  return lines.map(({ line, start, end, width }, i) =>
    place(
      line,
      align ? left + 1 + Math.max(0, room - width * size) * align : zero.x,
      first - i * LEADING * size,
      start,
      end,
    ),
  );
}

/** Replace `annot`'s appearance by `content`, drawn in `fonts`. */
async function setAppearance(
  doc: PdfDocument,
  annot: number,
  content: string,
  fonts: EmbeddedText,
): Promise<void> {
  const m = doc.m;
  const { box, matrix } = boxOf(doc, annot);
  const base = (await RawPdf.parse(await createBlankDocument(1)))!;
  const page = base.pageNumberAt(0)!;
  let next = base.highestObjectNumber + 1;
  const [form, wrapper] = [next++, next++];
  const objects: RevisionObject[] = [];
  const opacity = readOpacity(doc, annot);
  const resources = `<< /Font << ${await fonts.fonts(() => next++, objects)} >> /ExtGState << /GS << /CA ${opacity} /ca ${opacity} >> >> >>`;
  objects.push(
    {
      num: form,
      body: streamObject(
        `<< /Type /XObject /Subtype /Form /BBox [${box.join(' ')}] /Resources ${resources} >>`,
        fromLatin1(content),
      ),
    },
    // PDFium copies the page's content into the appearance but gives it one resource only, the
    // whole page as the form /EPDFWRAP: so the page itself draws a form of that name
    { num: wrapper, body: streamObject('<< >>', fromLatin1('/EPDFWRAP Do')) },
    {
      num: page,
      body: fromLatin1(
        `<< /Type /Page /Parent ${base.dictRef(base.objectBody(page)!, 'Parent')} 0 R /MediaBox [${box.join(' ')}] /Contents ${wrapper} 0 R /Resources << /XObject << /EPDFWRAP ${form} 0 R >> >> >>`,
      ),
    },
  );
  const source = await PdfDocument.open(appendRevision(base, objects)!);
  try {
    const turned = (values: number[]) =>
      withAlloc(m, 24, (ptr) => {
        values.forEach((value, i) => writeF32(m, ptr + 4 * i, value));
        return m.EPDFAnnot_SetAPMatrix(annot, 0, ptr);
      });
    if (!m.EPDFAnnot_SetAppearanceFromPage(annot, source.handle, 0) || (matrix && !turned(matrix)))
      throw new PdfError('INTERNAL', 'Cannot set the appearance');
  } finally {
    source.dispose();
  }
}

async function drawText(doc: PdfDocument, annot: number, drawing: UndrawnText): Promise<void> {
  const fonts = new EmbeddedText();
  if (drawing.layout === 'stamp') {
    const { left, bottom, right, top } = readAnnotRect(doc, annot);
    const line = fonts.line(drawing.text.normalize());
    const size = Math.min((top - bottom) * 0.55, (right - left - 16) / line.width);
    const x = (left + right - line.width * size) / 2;
    const y = (bottom + top) / 2 - CENTRE * size;
    const { r, g, b } = drawing.color;
    const rgb = [r, g, b].map((n) => (n / 255).toFixed(4)).join(' ');
    return setAppearance(
      doc,
      annot,
      `${appearanceOf(doc, annot)}\nBT ${rgb} rg ${x} ${y} Td ${line.show(size.toFixed(3))} ET`,
      fonts,
    );
  }
  const { layout, render } = drawing;
  // a Korean syllable typed as its letters has a glyph as a whole only
  const text = Array.isArray(drawing.text)
    ? drawing.text.map((label) => label.normalize())
    : drawing.text.normalize();
  const show = (block: string, lines: string) =>
    `BT\n${/^[-\d. ]+ (?:g|rg|k)$/m.exec(block)?.[0] ?? ''}\n${lines}\nET`;
  let appearance: string;
  if (Array.isArray(text)) {
    appearance = appearanceOf(doc, annot);
    const { left, right, top } = readFrame(doc, annot, appearance);
    const size = drawing.size || 12;
    const high = LEADING * size;
    let row = 0;
    // a row without any character it knows has no height for PDFium: all are placed again
    appearance = appearance.replace(ROW, (block, bar?: string) => {
      const y = top - high * row;
      const label = fonts.line(text[row++] ?? '').show(String(size));
      const line = show(block, `${left} ${(y - ASCENT * size).toFixed(3)} Td ${label}`);
      return bar ? ` re n\n${left} ${y - high} ${right - left} ${high} re f\nQ\n${line}` : line;
    });
  } else {
    render(annot, layout === 'comb' ? '0'.repeat(lettersOf(text)) : '0');
    appearance = appearanceOf(doc, annot);
    render(annot, drawing.text as string);
    const lines = layOut(fonts, text, drawing, readFrame(doc, annot, appearance)).join('\n');
    appearance = appearance.replace(TEXT, (block) => show(block, lines));
  }
  await setAppearance(doc, annot, appearance, fonts);
}

export async function drawMissingText(doc: PdfDocument): Promise<void> {
  if (doc.keepAppearances()) redrawFields(doc);
  const noted = [...doc.undrawnText];
  doc.undrawnText.clear();
  for (const [id, drawing] of noted) {
    const page = doc.page(drawing.pageIndex);
    const annot = doc.m.EPDFPage_GetAnnotByObjectNumber(page, id);
    if (!annot) continue;
    try {
      try {
        await prepareText([drawing.text].flat().join(''));
      } catch (error) {
        if (drawing.typed || !(error instanceof FallbackFontError && error.reason === 'coverage'))
          throw error;
      }
      await drawText(doc, annot, drawing);
    } finally {
      doc.m.FPDFPage_CloseAnnot(annot);
    }
  }
}
