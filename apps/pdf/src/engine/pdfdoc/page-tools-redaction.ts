// SPDX-License-Identifier: Apache-2.0
import type { JpegEncoder } from '../pdfium/compress';
import { PdfDocument } from '../pdfium/document';
import { openToWrite } from '../text/pdfdoc/prepareForEditing';
import {
  applyRedactions,
  listRedactions,
  markAreaRedaction,
  markTextRedaction,
  selectedSensitiveTerms,
} from '../pdfium/redact';
import { pageHasImage } from '../pdfium/page-content';
import { intersects } from '../pdfium/removable';
import { printCheck } from '../pdfium/scan';
import { readLetters, type Letter } from '../pdfium/text';
import { readFields } from '../pdfium/forms';
import type { Rect } from '../pdfium/links';
import { PdfError } from '../errors';
import { countSignatures } from '../pdfium/signatures';

interface VisibleCharacter extends Letter {
  start: number;
  box: Rect;
}

const ENTANGLED = 'The text cannot be redacted without changing text outside it';
/** PDFium rounds the kerning of a line it writes anew: its letters move by up to 0.015 pt in real files. */
const ROUNDING_PT = 0.05;

/** The page's Unicode text, its character boundaries and every visible character's box. */
function visibleText(doc: PdfDocument, pageIndex: number, refuse: (message: string) => never) {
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

/** What is to go from the page at `index`: one unique occurrence of a text, or all in an area. */
export type RedactionTarget = { index: number } & ({ find: string } | { area: Rect });

/** `pictures` are zero-based pages; `terms` are looked for elsewhere in the result. */
export interface RedactedTexts {
  bytes: Uint8Array;
  pictures: number[];
  removed: (string | number)[];
  terms: string[];
}

/**
 * Truly remove the targets from their pages, in an isolated copy of
 * `bytes`. All are marked before any is applied, as a page can become a picture without text.
 * Refuses a signed source (a full rewrite breaks its signatures), pending manual redaction
 * marks, a missing or repeated phrase, a scan, and a phrase that takes or moves a character
 * outside the targets; the error's `detail` is the number of the target refused. The
 * caller commits the bytes; `pictures` are the pages that became one, `terms` the texts that went.
 */
export async function redactExactTexts(
  bytes: Uint8Array,
  targets: readonly RedactionTarget[],
  password?: string,
  encodeJpeg?: JpegEncoder,
  progress?: () => void,
): Promise<RedactedTexts> {
  const all: RedactedTexts = { bytes, pictures: [], removed: [], terms: [] };
  const waiting = [[...targets.keys()]];
  while (waiting.length) {
    const chosen = waiting.shift()!;
    const done = await redactTogether(all.bytes, targets, chosen, password, encodeJpeg, progress);
    if ('moved' in done) {
      // together they do not tell which one moved the letter, and an area may
      const here = (at: number) => targets[at]!.index === done.moved;
      const others = chosen.filter((at) => !here(at));
      waiting.unshift(...chosen.filter(here).map((at) => [at]), ...(others.length ? [others] : []));
      continue;
    }
    all.bytes = done.bytes;
    all.pictures = [...all.pictures, ...done.pictures].sort((a, b) => a - b);
    all.removed = [...new Set([...all.removed, ...done.removed])];
    all.terms.push(...done.terms);
  }
  return all;
}

/** The `chosen` targets in one go, or the page of several of them on which another letter moved. */
async function redactTogether(
  bytes: Uint8Array,
  targets: readonly RedactionTarget[],
  chosen: readonly number[],
  password?: string,
  encodeJpeg?: JpegEncoder,
  progress?: () => void,
): Promise<RedactedTexts | { moved: number }> {
  let at = chosen[0] ?? 0;
  const refuse = (message: string): never => {
    throw new PdfError('UNSUPPORTED', message, at);
  };
  const doc = await openToWrite(bytes, password);
  const read = (index: number) => {
    progress?.();
    const page = visibleText(doc, index, refuse);
    const letters = page.characters.length;
    const misses = printCheck(doc, index, page.characters);
    const taken = new Map<VisibleCharacter, number>();
    const quads: { at: number; quad: Rect }[] = [];
    return { ...page, whole: page.text, letters, quads, taken, misses };
  };
  const pages = new Map<number, ReturnType<typeof read>>();
  /** A later phrase is looked for in the text that stays. */
  const take = (page: ReturnType<typeof read>, gone: Set<VisibleCharacter>) => {
    for (const letter of gone) {
      const { start, text } = letter;
      page.taken.set(letter, at);
      page.text =
        page.text.slice(0, start) +
        text.replace(/./gs, '\0') +
        page.text.slice(start + text.length);
    }
    page.characters = page.characters.filter((c) => !gone.has(c));
  };
  /** Why a phrase that stood on the page is not there any more, if an earlier target took of it. */
  const cut = ({ whole, taken, characters }: ReturnType<typeof read>, find: string) => {
    const start = whole.indexOf(find);
    if (start < 0) return undefined;
    const inside = (c: VisibleCharacter) =>
      c.start < start + find.length && c.start + c.text.length > start;
    const by = [...taken].find(([letter]) => inside(letter));
    if (!by) return undefined;
    const earlier = targets[by[1]]!;
    // by its words: best-effort numbers the ops anew without those refused
    const name = 'find' in earlier ? `"${earlier.find}"` : 'an area (pdf_redact_area)';
    const gone = `on page ${earlier.index + 1} already went with the redaction of ${name}`;
    return characters.some(inside)
      ? `a part of "${find}" ${gone}: give only the words that are left`
      : `"${find}" ${gone}`;
  };
  const hasPhrase = (index: number) =>
    chosen.some((n) => 'find' in targets[n]! && targets[n]!.index === index);
  const areas = new Map<number, Rect[]>();
  let terms: string[];
  let output: Uint8Array;
  let applied: Awaited<ReturnType<typeof applyRedactions>>;
  try {
    // a blank signature field signs nothing (the shared check, saveDocument's isSigned)
    if (countSignatures(doc) > 0)
      refuse('Redaction is not available on a signed PDF: it would break the signatures');
    if (listRedactions(doc).length)
      refuse('Apply or remove the existing manual redaction marks first');
    for (at of chosen) {
      const target = targets[at]!;
      const { index } = target;
      if ('area' in target) {
        const { area } = target;
        markAreaRedaction(doc, index, area);
        areas.set(index, [...(areas.get(index) ?? []), area]);
        if (!hasPhrase(index)) continue;
        const page = pages.get(index) ?? read(index);
        take(page, new Set(page.characters.filter((c) => intersects(area, c.box))));
        pages.set(index, page);
        continue;
      }
      const { find } = target;
      if (!find.trim() || find.length > 4096) refuse('The redaction text is empty or too long');
      if (!Number.isInteger(index) || index < 0 || index >= doc.pageCount)
        refuse('The redaction page does not exist');
      const page = pages.get(index) ?? read(index);
      const start = page.text.indexOf(find);
      const end = start + find.length;
      const quoted = `"${find}"`;
      const pageNumber = index + 1;
      if (start < 0) {
        const why = cut(page, find);
        if (why) refuse(why);
        // a filled form value is drawn by its widget, never part of the page's text
        const field = readFields(doc, index).find((f) => f.value.includes(find));
        // its words can still stand there to read: never "not in the text"
        if (!field && !page.letters && pageHasImage(doc, index))
          refuse(
            `page ${pageNumber} is a picture, its text cannot be searched: ${quoted} may be visible on it. Look at the page and redact the area of the words (pdf_redact_area)`,
          );
        refuse(
          field
            ? `${quoted} is in the value of the form field "${field.name}" on page ${pageNumber}, not in the page's text: flatten the form first (pdf_fields_flatten), or redact the field's area (pdf_redact_area)`
            : `${quoted} is not in the text of page ${pageNumber}`,
        );
      }
      if (start !== page.text.lastIndexOf(find))
        refuse(
          `${quoted} is found more than once on page ${pageNumber}: give more of the text around it, or redact its area (pdf_redact_area)`,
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
      take(page, new Set(selected));
      for (const quad of quads) page.quads.push({ at, quad });
      pages.set(index, page);
      markTextRedaction(doc, index, quads);
    }
    for (const { characters, quads } of pages.values()) {
      const touching = quads.find(({ quad }) => characters.some((c) => intersects(quad, c.box)));
      if (!touching) continue;
      at = touching.at;
      refuse(ENTANGLED);
    }
    const asked = chosen.map((n) => targets[n]!);
    terms = [
      ...selectedSensitiveTerms(doc, areas),
      ...asked.flatMap((target) => ('find' in target ? target.find : [])),
    ];
    applied = await applyRedactions(doc, { phrases: terms, encodeJpeg, progress });
    if (applied.pages.length !== new Set(asked.map(({ index }) => index)).size)
      refuse('The redaction did not affect its pages');
    output = doc.save();
  } finally {
    doc.dispose();
  }
  // nothing on a picture of a page can have moved
  for (const index of applied.pictures) pages.delete(index);
  const reopened = await PdfDocument.open(output, password);
  try {
    for (const [index, { characters: kept }] of pages) {
      progress?.();
      const onPage = chosen.filter((n) => targets[n]!.index === index);
      at = onPage[0]!;
      const actual = visibleText(reopened, index, refuse).characters;
      if (
        actual.length !== kept.length ||
        actual.some((character, i) => {
          const original = kept[i]!;
          return (
            character.text !== original.text ||
            (Object.keys(original.box) as (keyof Rect)[]).some(
              (key) => Math.abs(character.box[key] - original.box[key]) > ROUNDING_PT,
            )
          );
        })
      ) {
        if (onPage.length > 1) return { moved: index };
        refuse(ENTANGLED);
      }
    }
  } finally {
    reopened.dispose();
  }
  return { bytes: output, pictures: applied.pictures, removed: applied.removed, terms };
}
