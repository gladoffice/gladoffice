// SPDX-License-Identifier: Apache-2.0
/** Sequential Bates labels in displayed page coordinates, including rotated pages. */
import type { PdfDocument } from './document';
import type { PageNumberPosition } from './decorations';
import {
  createTextObjects,
  generateContent,
  insertObject,
  objectsBounds,
  type TextStyle,
} from './objects';
import { ensureFontsForText } from '../fonts/fallback';
import { displayToPageMatrix } from './coords';

export interface BatesOptions {
  start: number;
  digits: number;
  prefix: string;
  suffix: string;
  position: PageNumberPosition;
  margin: number;
  style: TextStyle;
  pages: number[];
}
export function batesLabel(
  options: Pick<BatesOptions, 'start' | 'digits' | 'prefix' | 'suffix'>,
  offset: number,
): string {
  if (
    !Number.isSafeInteger(options.start) ||
    options.start < 0 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(options.start + offset) ||
    !Number.isInteger(options.digits) ||
    options.digits < 1 ||
    options.digits > 15
  )
    throw new Error('Invalid Bates number range');
  if (
    options.prefix.length + options.suffix.length > 200 ||
    /[\r\n]/.test(options.prefix + options.suffix)
  )
    throw new Error('The Bates prefix and suffix must fit on one line');
  return (
    options.prefix + String(options.start + offset).padStart(options.digits, '0') + options.suffix
  );
}
export async function addBatesNumbers(doc: PdfDocument, options: BatesOptions): Promise<number> {
  if (
    !Number.isFinite(options.margin) ||
    options.margin < 0 ||
    !Number.isFinite(options.style.size) ||
    options.style.size < 4
  )
    throw new Error('Invalid Bates label placement');
  if (
    new Set(options.pages).size !== options.pages.length ||
    options.pages.some((p) => !Number.isInteger(p) || p < 0 || p >= doc.pageCount)
  )
    throw new Error('Invalid Bates page selection');
  const labels = options.pages.map((_, offset) => batesLabel(options, offset));
  await ensureFontsForText(labels.join(''));
  const [vertical, anchor] = options.position.split('-') as [
    'top' | 'bottom',
    'left' | 'center' | 'right',
  ];
  if (!['top', 'bottom'].includes(vertical) || !['left', 'center', 'right'].includes(anchor))
    throw new Error('Invalid Bates position');
  for (let i = 0; i < options.pages.length; i++) {
    const page = options.pages[i]!,
      info = doc.pageInfo(page);
    const x =
      anchor === 'left'
        ? options.margin
        : anchor === 'right'
          ? info.width - options.margin
          : info.width / 2;
    const y =
      vertical === 'top' ? info.height - options.margin - options.style.size : options.margin;
    const objects = createTextObjects(doc, labels[i]!, options.style, { x, y, anchor });
    const b = objectsBounds(doc, objects);
    if (
      !objects.length ||
      b.left < 0 ||
      b.right > info.width ||
      b.bottom < 0 ||
      b.top > info.height
    ) {
      for (const obj of objects) doc.m.FPDFPageObj_Destroy(obj);
      throw new Error('Bates label does not fit on the page');
    }
    const transform = displayToPageMatrix(doc, page);
    for (const obj of objects) {
      doc.m.FPDFPageObj_Transform(obj, ...transform);
      insertObject(doc, page, obj);
    }
    generateContent(doc, page);
  }
  return options.start + options.pages.length;
}
