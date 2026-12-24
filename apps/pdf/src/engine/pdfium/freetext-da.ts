// SPDX-License-Identifier: Apache-2.0
/** A FreeText's colours in /DA: the callout stroke kept beside the text colour (pdf-agent.md). */
import type { PdfDocument } from './document';
import { noteUndrawnText } from './undrawn-text';
import {
  COLOR_TEXT,
  defaultAppearance,
  readColor,
  setColor,
  setStr,
  str,
  type RGB,
} from './annot-fields';

// a run of digits splits only one way, so a crafted /DA cannot make the match backtrack
const NUM = String.raw`[-+]?(?:\d+(?:\.\d*)?|\.\d+)\s+`;
const DA_STROKE = new RegExp(`(${NUM})(${NUM})(${NUM})RG\\b\\s*`);
const DA_FILL = new RegExp(`${NUM}(?:g|(?:${NUM}){2}rg|(?:${NUM}){3}k)\\b\\s*`, 'g');
const pdfColor = (c: RGB) => [c.r, c.g, c.b].map((v) => +((v & 255) / 255).toFixed(4)).join(' ');

/** A FreeText callout's stroke colour of its own: /DA's RG, which draws no text (pdf-agent.md). */
export function freeTextStroke(doc: PdfDocument, annot: number): RGB | null {
  const found = DA_STROKE.exec(str(doc, annot, 'DA'));
  if (!found) return null;
  const [r, g, b] = found.slice(1, 4).map((v) => Math.round(parseFloat(v) * 255));
  return { r: r!, g: g!, b: b! };
}

/**
 * PDFium draws a callout's text in /TextColor and its border and line in /DA's fill colour,
 * so /DA holds the stroke colour while the appearance is drawn; afterwards /DA gets back the
 * text colour other readers lay the text out in, with the stroke as RG. Without a callout line
 * PDFium draws text and border both in /DA's colour, and an /AP of our own would lose its font
 * resources (FPDFAnnot_SetAP writes none), so a plain text box has no stroke colour.
 */
function generateFreeText(doc: PdfDocument, annot: number, stroke: RGB | null): void {
  const m = doc.m;
  const da = str(doc, annot, 'DA').replace(new RegExp(DA_STROKE.source, 'g'), '').trim();
  if (m.EPDFAnnot_GetCalloutLineCount(annot) === 0) stroke = null;
  if (stroke && da) {
    if (!readColor(doc, annot, COLOR_TEXT))
      setColor(doc, annot, COLOR_TEXT, defaultAppearance(doc, annot)?.color ?? null);
    setStr(doc, annot, 'DA', `${pdfColor(stroke)} rg ${da.replace(DA_FILL, '')}`);
  }
  m.EPDFAnnot_GenerateAppearance(annot);
  if (da) setStr(doc, annot, 'DA', stroke ? `${pdfColor(stroke)} RG ${da}` : da);
}

/** Draw a text box; `typed`: its text is new, not from the file. */
export function drawFreeText(
  doc: PdfDocument,
  pageIndex: number,
  annot: number,
  stroke: RGB | null,
  typed: boolean,
): void {
  generateFreeText(doc, annot, stroke);
  noteUndrawnText(doc, annot, {
    pageIndex,
    text: str(doc, annot, 'Contents'),
    layout: 'lines',
    size: 1,
    typed,
    render: (target, text) => {
      setStr(doc, target, 'Contents', text);
      generateFreeText(doc, target, stroke);
    },
  });
}
