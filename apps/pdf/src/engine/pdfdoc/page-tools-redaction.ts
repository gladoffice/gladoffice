// SPDX-License-Identifier: Apache-2.0
import { PdfDocument } from '../pdfium/document';
import { readF64, withAlloc } from '../pdfium/memory';
import { applyRedactions, listRedactions, markTextRedaction } from '../pdfium/redact';
import type { TextPlace } from '../pdfium/text-places';
import { withTextPage } from '../pdfium/text';
import { readFields } from '../pdfium/forms';
import type { Rect } from '../pdfium/links';
import { PdfError } from '../errors';
import { countSignatures } from '../sign/verify';

interface VisibleCharacter {
  start: number;
  text: string;
  rect: Rect;
}

const refuse = (message: string): never => {
  throw new PdfError('UNSUPPORTED', message);
};

/** The page's Unicode text, its character boundaries and every visible character's box. */
function visibleText(
  doc: PdfDocument,
  pageIndex: number,
): { text: string; boundaries: Set<number>; characters: VisibleCharacter[] } {
  return withTextPage(doc, pageIndex, (textPage) =>
    withAlloc(doc.m, 32, (ptr) => {
      const count = doc.m.FPDFText_CountChars(textPage);
      if (count < 0 || count > 1_000_000) refuse('The page has too much text to redact');
      let text = '';
      const boundaries = new Set<number>([0]);
      const characters: VisibleCharacter[] = [];
      for (let index = 0; index < count; index++) {
        const unicode = doc.m.FPDFText_GetUnicode(textPage, index);
        if (!unicode || unicode > 0x10ffff) continue;
        const value = String.fromCodePoint(unicode);
        const start = text.length;
        text += value;
        boundaries.add(text.length);
        if (!value.trim()) continue;
        if (!doc.m.FPDFText_GetCharBox(textPage, index, ptr, ptr + 8, ptr + 16, ptr + 24))
          refuse('A character has no position to redact');
        const rect = {
          left: readF64(doc.m, ptr),
          right: readF64(doc.m, ptr + 8),
          bottom: readF64(doc.m, ptr + 16),
          top: readF64(doc.m, ptr + 24),
        };
        if (!Object.values(rect).every(Number.isFinite) || rect.left > rect.right)
          refuse('A character position is invalid');
        characters.push({ start, text: value, rect });
      }
      return { text, boundaries, characters };
    }),
  );
}

/**
 * Truly remove one unique occurrence of `phrase` from a page, in an isolated copy of
 * `bytes`. Refuses a signed source (a full rewrite breaks its signatures), pending
 * manual redaction marks, a missing or repeated phrase, and any result in which a
 * character outside the phrase moved or disappeared. The caller commits the bytes.
 */
export async function redactExactText(
  bytes: Uint8Array,
  pageIndex: number,
  phrase: string,
  password?: string,
  onElsewhere?: (places: TextPlace[]) => void,
): Promise<Uint8Array> {
  if (!phrase.trim() || phrase.length > 4096) refuse('The redaction text is empty or too long');
  const doc = await PdfDocument.open(bytes, password);
  let output: Uint8Array;
  let kept: VisibleCharacter[];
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
    kept = page.characters.filter((c) => c.start < start || c.start >= end);
    const quads = selected.map((c) => c.rect).filter((r) => r.left < r.right && r.bottom < r.top);
    if (!quads.length || quads.length !== selected.length)
      refuse('There is no visible text to redact');
    markTextRedaction(doc, pageIndex, quads);
    if (applyRedactions(doc, { sensitiveTerms: [phrase], onElsewhere }) !== 1)
      refuse('The redaction did not affect exactly its page');
    output = doc.save();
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
      refuse('The text cannot be redacted without changing text outside it');
  } finally {
    reopened.dispose();
  }
  return output;
}
