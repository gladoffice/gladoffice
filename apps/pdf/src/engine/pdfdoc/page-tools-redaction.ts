// SPDX-License-Identifier: Apache-2.0
import type { JpegEncoder } from '../pdfium/compress';
import { PdfDocument } from '../pdfium/document';
import { applyRedactions, listRedactions, markTextRedaction } from '../pdfium/redact';
import { intersects } from '../pdfium/removable';
import { readLetters } from '../pdfium/text';
import { readFields } from '../pdfium/forms';
import type { Rect } from '../pdfium/links';
import { PdfError } from '../errors';
import { countSignatures } from '../sign/verify';

interface VisibleCharacter {
  start: number;
  text: string;
  rect: Rect;
  hidden: boolean;
}

const refuse = (message: string): never => {
  throw new PdfError('UNSUPPORTED', message);
};

const ENTANGLED = 'The text cannot be redacted without changing text outside it';

/** The page's Unicode text, its character boundaries and every visible character's box. */
function visibleText(
  doc: PdfDocument,
  pageIndex: number,
): { text: string; boundaries: Set<number>; characters: VisibleCharacter[] } {
  let text = '';
  const boundaries = new Set<number>([0]);
  const characters: VisibleCharacter[] = [];
  for (const { text: value, box, hidden } of readLetters(doc, pageIndex)) {
    const start = text.length;
    text += value;
    boundaries.add(text.length);
    if (!value.trim()) continue;
    if (!box) return refuse('A character has no position to redact');
    characters.push({ start, text: value, rect: box, hidden });
  }
  return { text, boundaries, characters };
}

/**
 * Truly remove one unique occurrence of `phrase` from a page, in an isolated copy of
 * `bytes`. Refuses a signed source (a full rewrite breaks its signatures), pending
 * manual redaction marks, a missing or repeated phrase, and any result in which a
 * character outside the phrase moved or disappeared. The caller commits the bytes; `picture`
 * says that the page became one.
 */
export async function redactExactText(
  bytes: Uint8Array,
  pageIndex: number,
  phrase: string,
  password?: string,
  encodeJpeg?: JpegEncoder,
): Promise<{ bytes: Uint8Array; picture: boolean; removed: (string | number)[] }> {
  if (!phrase.trim() || phrase.length > 4096) refuse('The redaction text is empty or too long');
  const doc = await PdfDocument.open(bytes, password);
  let output: Uint8Array;
  let kept: VisibleCharacter[];
  let removed: (string | number)[];
  try {
    // a blank signature field signs nothing (the shared check, saveDocument's isSigned)
    if (countSignatures(doc) > 0)
      refuse('Redaction is not available on a signed PDF: it would break the signatures');
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.pageCount)
      refuse('The redaction page does not exist');
    if (listRedactions(doc).length)
      refuse('Apply or remove the existing manual redaction marks first');
    const page = visibleText(doc, pageIndex);
    const start = page.text.indexOf(phrase);
    const end = start + phrase.length;
    const quoted = `"${phrase}"`;
    const pageNumber = pageIndex + 1;
    if (start < 0) {
      // a filled form value is drawn by its widget, never part of the page's text
      const field = readFields(doc, pageIndex).find((f) => f.value.includes(phrase));
      refuse(
        field
          ? `${quoted} is in the value of the form field "${field.name}" on page ${pageNumber}, not in the page's text: flatten the form first (pdf_fields_flatten), or redact the field's area (pdf_redact_area)`
          : `${quoted} is not in the text of page ${pageNumber}`,
      );
    }
    if (start !== page.text.lastIndexOf(phrase))
      refuse(
        `${quoted} is found more than once on page ${pageNumber}: give more of the text around it`,
      );
    if (!page.boundaries.has(start) || !page.boundaries.has(end))
      refuse(`${quoted} starts or ends inside a character on page ${pageNumber}`);
    const selected = page.characters.filter((c) => c.start >= start && c.start < end);
    if (selected.some((c) => c.hidden))
      refuse(
        `${quoted} is in hidden text on page ${pageNumber}, a scan: its text does not show where the words are printed, so redact their area instead (pdf_redact_area)`,
      );
    kept = page.characters.filter((c) => c.start < start || c.start >= end);
    const quads = selected.map((c) => c.rect).filter((r) => r.left < r.right && r.bottom < r.top);
    if (!quads.length || quads.length !== selected.length)
      refuse('There is no visible text to redact');
    if (kept.some((c) => !c.hidden && quads.some((quad) => intersects(quad, c.rect))))
      refuse(ENTANGLED);
    markTextRedaction(doc, pageIndex, quads);
    const applied = await applyRedactions(doc, { phrase, encodeJpeg });
    if (applied.pages.length !== 1) refuse('The redaction did not affect exactly its page');
    output = doc.save();
    removed = applied.removed;
    // nothing on a picture of the page can have moved
    if (applied.pictures.length) return { bytes: output, picture: true, removed };
  } finally {
    doc.dispose();
  }
  const reopened = await PdfDocument.open(output, password);
  try {
    const actual = visibleText(reopened, pageIndex).characters;
    if (
      actual.length !== kept.length ||
      actual.some((character, index) => {
        const original = kept[index]!;
        return (
          character.text !== original.text ||
          (Object.keys(original.rect) as (keyof Rect)[]).some(
            (key) => Math.abs(character.rect[key] - original.rect[key]) > 0.001,
          )
        );
      })
    )
      refuse(ENTANGLED);
  } finally {
    reopened.dispose();
  }
  return { bytes: output, picture: false, removed };
}
