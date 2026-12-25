// SPDX-License-Identifier: Apache-2.0
import type { JpegEncoder } from '../pdfium/compress';
import { PdfDocument } from '../pdfium/document';
import { applyRedactions, listRedactions, markTextRedaction } from '../pdfium/redact';
import { intersects } from '../pdfium/removable';
import { printCheck } from '../pdfium/scan';
import { readLetters, type Letter } from '../pdfium/text';
import { readFields } from '../pdfium/forms';
import type { Rect } from '../pdfium/links';
import { PdfError } from '../errors';
import { countSignatures } from '../sign/verify';

interface VisibleCharacter extends Letter {
  start: number;
  box: Rect;
}

const refuse = (message: string): never => {
  throw new PdfError('UNSUPPORTED', message);
};

const ENTANGLED = 'The text cannot be redacted without changing text outside it';

/** The page's Unicode text, its character boundaries and every visible character's box. */
function visibleText(doc: PdfDocument, pageIndex: number) {
  let text = '';
  const boundaries = new Set<number>([0]);
  const characters: VisibleCharacter[] = [];
  for (const { text: value, drawn, box } of readLetters(doc, pageIndex)) {
    const start = text.length;
    text += value;
    boundaries.add(text.length);
    if (!value.trim()) continue;
    if (!box) return refuse('A character has no position to redact');
    characters.push({ start, text: value, drawn, box });
  }
  return { text, boundaries, characters };
}

/**
 * Truly remove one unique occurrence of each text from its page, in an isolated copy of
 * `bytes`. All are marked before any is applied, as a page can become a picture without text.
 * Refuses a signed source (a full rewrite breaks its signatures), pending manual redaction
 * marks, a missing or repeated phrase, a scan, and any result in which a character outside the
 * phrases moved or disappeared. The caller commits the bytes; `pictures` are the pages that
 * became one.
 */
export async function redactExactTexts(
  bytes: Uint8Array,
  targets: readonly { index: number; find: string }[],
  password?: string,
  encodeJpeg?: JpegEncoder,
): Promise<{ bytes: Uint8Array; pictures: number[]; removed: (string | number)[] }> {
  const doc = await PdfDocument.open(bytes, password);
  const read = (index: number) => {
    const page = visibleText(doc, index);
    return { ...page, quads: [] as Rect[], misses: printCheck(doc, index, page.characters) };
  };
  const pages = new Map<number, ReturnType<typeof read>>();
  let output: Uint8Array;
  let applied: Awaited<ReturnType<typeof applyRedactions>>;
  try {
    // a blank signature field signs nothing (the shared check, saveDocument's isSigned)
    if (countSignatures(doc) > 0)
      refuse('Redaction is not available on a signed PDF: it would break the signatures');
    if (listRedactions(doc).length)
      refuse('Apply or remove the existing manual redaction marks first');
    for (const { index, find } of targets) {
      if (!find.trim() || find.length > 4096) refuse('The redaction text is empty or too long');
      if (!Number.isInteger(index) || index < 0 || index >= doc.pageCount)
        refuse('The redaction page does not exist');
      const page = pages.get(index) ?? read(index);
      const start = page.text.indexOf(find);
      const end = start + find.length;
      const quoted = `"${find}"`;
      const pageNumber = index + 1;
      if (start < 0) {
        // a filled form value is drawn by its widget, never part of the page's text
        const field = readFields(doc, index).find((f) => f.value.includes(find));
        refuse(
          field
            ? `${quoted} is in the value of the form field "${field.name}" on page ${pageNumber}, not in the page's text: flatten the form first (pdf_fields_flatten), or redact the field's area (pdf_redact_area)`
            : `${quoted} is not in the text of page ${pageNumber}`,
        );
      }
      if (start !== page.text.lastIndexOf(find))
        refuse(
          `${quoted} is found more than once on page ${pageNumber}: give more of the text around it`,
        );
      if (!page.boundaries.has(start) || !page.boundaries.has(end))
        refuse(`${quoted} starts or ends inside a character on page ${pageNumber}`);
      const selected = page.characters.filter((c) => c.start >= start && c.start < end);
      if (page.misses(selected))
        refuse(
          `${quoted} cannot be redacted as text: text on page ${pageNumber} is hidden or lies under a picture, as on a scan, so it does not show where the words are printed. Redact their area instead (pdf_redact_area)`,
        );
      const quads = selected.map((c) => c.box).filter((r) => r.left < r.right && r.bottom < r.top);
      if (!quads.length || quads.length !== selected.length)
        refuse('There is no visible text to redact');
      page.characters = page.characters.filter((c) => c.start < start || c.start >= end);
      // a later phrase is looked for in the text that stays
      page.text = page.text.slice(0, start) + '\0'.repeat(find.length) + page.text.slice(end);
      page.quads.push(...quads);
      pages.set(index, page);
      markTextRedaction(doc, index, quads);
    }
    for (const { characters, quads } of pages.values())
      if (characters.some((c) => quads.some((quad) => intersects(quad, c.box)))) refuse(ENTANGLED);
    applied = await applyRedactions(doc, { phrases: targets.map(({ find }) => find), encodeJpeg });
    if (applied.pages.length !== pages.size) refuse('The redaction did not affect its pages');
    output = doc.save();
  } finally {
    doc.dispose();
  }
  // nothing on a picture of a page can have moved
  for (const index of applied.pictures) pages.delete(index);
  const reopened = await PdfDocument.open(output, password);
  try {
    for (const [index, { characters: kept }] of pages) {
      const actual = visibleText(reopened, index).characters;
      if (
        actual.length !== kept.length ||
        actual.some((character, i) => {
          const original = kept[i]!;
          return (
            character.text !== original.text ||
            (Object.keys(original.box) as (keyof Rect)[]).some(
              (key) => Math.abs(character.box[key] - original.box[key]) > 0.001,
            )
          );
        })
      )
        refuse(ENTANGLED);
    }
  } finally {
    reopened.dispose();
  }
  return { bytes: output, pictures: applied.pictures, removed: applied.removed };
}
