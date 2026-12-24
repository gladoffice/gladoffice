// SPDX-License-Identifier: Apache-2.0
/** Plain-text export, and what a form shows as text for every export. */
import { PdfDocument } from '../pdfium/document';
import {
  allFields,
  createField,
  deleteField,
  FIELD,
  FIELD_FLAG,
  readFields,
  shownText,
} from '../pdfium/forms';
import { extractPageText, readLetters } from '../pdfium/text';

/** The page's text with what its fields show, each beside the words of its line. */
function pageText(doc: PdfDocument, index: number): string {
  const fields = readFields(doc, index);
  if (!fields.length) return extractPageText(doc, index);
  const letters = readLetters(doc, index, true);
  const text = letters.map((letter) => letter.text);
  for (const field of fields) {
    const shown = shownText(doc, index, field);
    if (!shown) continue;
    const { left, bottom, top } = field.rect;
    const line = letters.flatMap(({ text, box }, at) => {
      const middle = box ? (box.bottom + box.top) / 2 : NaN;
      return text.trim() && middle > bottom && middle < top ? [{ at, x: box!.left }] : [];
    });
    line.sort((a, b) => a.x - b.x);
    const before = line.filter(({ x }) => x < left).at(-1);
    if (before) text[before.at] += ` ${shown}`;
    else if (line[0]) text[line[0].at] = `${shown} ${text[line[0].at]}`;
    else text.push(`\n${shown}`);
  }
  return text.join('');
}

/** Text of `pages` (all by default), pages separated by a form feed. */
export function documentText(doc: PdfDocument, pages?: number[]): string {
  const list = pages ?? Array.from({ length: doc.pageCount }, (_, i) => i);
  return list.map((i) => pageText(doc, i).replace(/\r\n?/g, '\n').trimEnd()).join('\n\f\n') + '\n';
}

/**
 * The PDF for the Office converter, which reads text fields as stored, also hidden ones, and no
 * drop-downs or lists: each of those becomes a text field with what it shows, or goes.
 */
export async function withShownFields(bytes: Uint8Array, password?: string): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    let changed = false;
    // from the last, as a deleted field moves the numbers of those after it
    for (const { pageIndex, field } of allFields(doc).reverse()) {
      const { type, rect, fontSize } = field;
      const value = shownText(doc, pageIndex, field);
      const mark = type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON;
      if (type === FIELD.PUSHBUTTON || type === FIELD.SIGNATURE) continue;
      if (mark ? value : type === FIELD.TEXTFIELD && value === field.value) continue;
      changed = true;
      deleteField(doc, pageIndex, field.index, false);
      const flags = value.includes('\n') ? FIELD_FLAG.MULTILINE : 0;
      if (value)
        createField(doc, pageIndex, { type: FIELD.TEXTFIELD, rect, value, fontSize, flags });
    }
    return changed ? doc.saveWithoutSecurity() : bytes;
  } finally {
    doc.dispose();
  }
}
