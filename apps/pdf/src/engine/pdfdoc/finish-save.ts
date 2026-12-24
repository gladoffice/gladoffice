// SPDX-License-Identifier: Apache-2.0
/**
 * What a save does after PDFium has written the document: our own additions, and taking out
 * everything that was deleted. Bytes and plain data in, bytes out, with no PDFium, so a worker can
 * do it (docs/spec/editors/pdf.md, PDFium off the page thread).
 */
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { preserveShadings } from '../text/pdfdoc/passes/preserveShadings';
import { closeXrefGaps, linkInfo } from '../pdfium/xref';
import {
  get,
  readCanonicalPdf,
  resolveValue,
  rewriteCanonicalPdf,
  set,
  type Value,
} from './compact';
import { withCopiedFields } from './form-copy';
import { separateCopiedFields } from './form-duplicate';
import { removeFields } from './form-remove';
import { finishOutline } from './outline';
import { withLabels } from './page-labels';
import { withoutDeleted, type Scrub } from './scrub';
import { stringEncryptor } from './stringSecurity';

export interface RawSave {
  /** As PDFium wrote it; can be a view of a larger buffer. */
  bytes: Uint8Array;
  /** Where the appended revision starts, when it is one: nothing before it may change. */
  appendedAt?: number;
  scrub: Scrub;
  /** The same document unprotected, when `needsReadable`. */
  readable?: Uint8Array;
  /** Objects that a redaction or Remove metadata takes out. */
  removed?: ReadonlySet<number> | null;
  /** To copy fields from: what a save would take out stays in. */
  copying?: boolean;
  /** The file had its objects in object streams, which PDFium never writes: they go into some again. */
  packed?: boolean;
  /** Take `/NeedAppearances` out. */
  keepAppearances?: boolean;
  /** The file had no form when it was opened, and has one now. */
  newForm?: boolean;
  /** The first entry of the Info in name order. */
  infoKey?: string;
  /** What each bookmark had before it moved, by its place, depth first. */
  outline?: (Value | undefined)[];
  /** The label of every page, once the pages changed in a file that has labels. */
  labels?: string[];
  copiedFields?: ReadonlyMap<number, string>;
  deletedWidgets?: ReadonlySet<number>;
  /** The files that pages came from, with each page and its copy. */
  sources?: { raw: RawSave; pages: [number, number][] }[];
  tooltips?: ReadonlyMap<number, string>;
  passwords?: string[];
  /** Edit mode: the file as opened, and the pages drawn anew, which may have lost their gradients. */
  shadings?: { opened: Uint8Array; pages: number[] };
}

/** Where the value of a set `/NeedAppearances` is, as PDFium writes it from `start` on, or -1. */
export function needAppearances(bytes: Uint8Array, start: number): number {
  const found = /\/NeedAppearances (?=true[/>])/.exec(toLatin1(bytes.subarray(start)));
  return found ? start + found.index + found[0].length : -1;
}

/**
 * Whether the clean-up must read what a protected file draws. Asked of the file written, as PDFium
 * does not call a document encrypted that was given its password in this session.
 */
export function needsReadable(bytes: Uint8Array, { pages, edited, deleted }: Scrub): boolean {
  if (!pages.size && !edited?.size && !deleted) return false;
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(toLatin1(bytes.subarray(-1024)));
  return !start || /\/Encrypt\b/.test(toLatin1(bytes.subarray(Number(start[1]))));
}

export function finishSave(raw: RawSave): Uint8Array {
  let { bytes } = raw;
  const { scrub, removed = null, copiedFields, deletedWidgets, sources = [], tooltips } = raw;
  if (raw.keepAppearances) {
    const at = needAppearances(bytes, raw.appendedAt ?? 0);
    // as long as `true`, so no object moves
    if (at > 0) bytes.set(fromLatin1('null'), at);
  }
  bytes = linkInfo(bytes, () => raw.infoKey);
  // a rewrite would break the signatures an appended revision keeps
  if (raw.appendedAt !== undefined) return exact(bytes);
  if (raw.newForm) bytes = withFields(bytes);
  if (raw.outline) bytes = finishOutline(bytes, raw.outline);
  if (raw.labels) bytes = withLabels(bytes, raw.labels, raw.passwords ?? []);
  if (copiedFields?.size) bytes = separateCopiedFields(bytes, copiedFields);
  // before added fields take their names, so a replaced page's names are free
  const added = sources.flatMap(({ pages }) => pages.map(([, copy]) => copy));
  if (deletedWidgets?.size) bytes = removeFields(bytes, deletedWidgets, added);
  if (sources.length)
    bytes = withCopiedFields(
      bytes,
      sources.map((from) => ({
        source: () => readCanonicalPdf(finishSave(from.raw)),
        pages: from.pages,
      })),
    );
  if (!raw.copying || removed)
    bytes = withoutDeleted(
      bytes,
      scrub,
      () => readCanonicalPdf(raw.readable!),
      removed,
      raw.packed && !tooltips?.size,
    );
  if (tooltips?.size) bytes = withTooltips(bytes, tooltips, raw);
  return raw.copying ? bytes : exact(closeXrefGaps(bytes));
}

/** The undo history holds a save, so it is no view of a larger buffer. */
const exact = (bytes: Uint8Array) =>
  bytes.length === bytes.buffer.byteLength ? bytes : bytes.slice();

/** `finishSave`, and in edit mode the gradients PDFium leaves out of a page it draws anew. */
export async function finishEdit(raw: RawSave): Promise<Uint8Array> {
  const bytes = finishSave(raw);
  if (!raw.shadings) return bytes;
  try {
    const { opened, pages } = raw.shadings;
    return (await preserveShadings(bytes, opened, { pages })) ?? bytes;
  } catch {
    return bytes; // still a correct save
  }
}

/**
 * PDFium makes a form dictionary for the font of a text box, without the /Fields that ISO 32000
 * requires, and other readers report the file as damaged.
 */
function withFields(bytes: Uint8Array): Uint8Array {
  return rewriteCanonicalPdf(bytes, {
    mutate: (pdf) => {
      const form = resolveValue(pdf, get(resolveValue(pdf, get(pdf.trailer, 'Root'))!, 'AcroForm'));
      if (form && !get(form, 'Fields')) set(form, 'Fields', { kind: 'array', items: [] });
    },
  });
}

function withTooltips(
  bytes: Uint8Array,
  tooltips: ReadonlyMap<number, string>,
  { passwords = [], removed, packed }: RawSave,
): Uint8Array {
  return rewriteCanonicalPdf(bytes, {
    packed,
    mutate: (pdf) => {
      const encrypt = stringEncryptor(pdf, passwords);
      const numbers = new Set(pdf.numbers);
      for (const [num, text] of tooltips) {
        if (!numbers.has(num) || removed?.has(num)) continue;
        const field = pdf.object(num);
        set(field.value, 'TU', encrypt(text, num, field.gen));
      }
      for (const num of pdf.numbers) {
        const object = pdf.object(num).value;
        const parent = get(object, 'Parent');
        const subtype = get(object, 'Subtype');
        if (
          subtype?.kind === 'atom' &&
          subtype.raw === '/Widget' &&
          parent?.kind === 'ref' &&
          tooltips.has(parent.num)
        )
          set(object, 'TU', undefined);
      }
    },
  });
}
