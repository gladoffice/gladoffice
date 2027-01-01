// SPDX-License-Identifier: Apache-2.0
/**
 * The operations that hold the page for long, by name: bytes and plain data in, bytes out, so the
 * PDFium worker can do them as the page does (docs/spec/editors/pdf.md, PDFium off the page thread).
 */
import { zipSync } from 'fflate';
import { setRegionMark } from '@gladoffice/platform/region';
import { FallbackFontError } from '../../engine/fonts/fallback';
import { setCjkRegion, type CjkRegion } from '../../engine/text/config';
import type { DecorationEdit } from '../../engine/pdfium/decorate';
import { finishSave } from '../../engine/pdfdoc/finish-save';
import { createGridSplit, type GridCount } from '../../engine/pdfdoc/page-tools-grid';
import type { NupOptions } from '../../engine/pdfdoc/page-tools-layout';
import { createNup } from '../../engine/pdfdoc/page-tools-nup';
import type { AccessibilityFix } from '../../engine/pdfdoc/accessibility-fix';
import type { CleanCopy } from '../../engine/pdfdoc/clean-copy';
import type { PdfTexts, WrittenTexts } from '../../engine/translate';
import type { RedactedTexts, RedactionTarget } from '../../engine/pdfdoc/page-tools-redaction';
import { scalePagesToPaper } from '../../engine/pdfdoc/page-tools-size';
import { movePages, reorderPages } from '../../engine/pdfdoc/reorder';
import { PdfError } from '../../engine/errors';
import {
  addReply,
  createAnnotation,
  deleteAnnotation,
  updateAnnotation,
  type AnnotationSpec,
} from '../../engine/pdfium/annots';
import { addAttachment, deleteAttachment } from '../../engine/pdfium/attachments';
import { writeBookmarks } from '../../engine/pdfium/bookmarks';
import { PdfDocument } from '../../engine/pdfium/document';
import { flattenForms } from '../../engine/pdfium/forms';
import { writePdfInfo } from '../../engine/pdfium/info';
import { addLink, type Rect } from '../../engine/pdfium/links';
import { clearMetadata } from '../../engine/pdfium/metadata';
import {
  clearCropBox,
  cropPages,
  deletePages,
  duplicatePages,
  replacePages,
  rotatePages,
  splitByRanges,
} from '../../engine/pdfium/pages';
import {
  applyRedactions,
  markAreaRedaction,
  markTextRedaction,
  redactedText,
} from '../../engine/pdfium/redact';
import { drawUndrawnText } from '../../engine/pdfium/undrawn-text';
import { encryptDocument, isEncrypted } from '../../engine/pdfium/security';
import { openToWrite } from '../../engine/text/pdfdoc/prepareForEditing';
import { encodeJpegInBrowser as encodeJpeg } from '../../engine/text/util/jpegEncoder';
import { insertPieces } from '../add-files/pieces';
import { rawDocument } from './saveDocument';

type Operation<Args extends unknown[], Result = Uint8Array> = (
  bytes: Uint8Array,
  password: string | undefined,
  ...args: Args
) => Promise<Result>;

const onDocument =
  <Args extends unknown[]>(
    change: (doc: PdfDocument, ...args: Args) => unknown,
    open: typeof openToWrite = (bytes, password) => PdfDocument.open(bytes, password),
  ): Operation<Args> =>
  async (bytes, password, ...args) => {
    const doc = await open(bytes, password);
    try {
      await change(doc, ...args);
      // without fonts a worker would draw what the file already says as `?`
      if (doc.undrawnText.size && typeof document === 'undefined')
        throw new PdfError('UNSUPPORTED', 'Only the page has the fonts for this text');
      await drawUndrawnText(doc);
      return finishSave(rawDocument(doc));
    } finally {
      doc.dispose();
    }
  };

/** Small changes, which take PDFium a write of the whole document all the same. */
const edits = {
  annotate(doc: PdfDocument, items: { pageIndex: number; spec: AnnotationSpec }[]) {
    for (const { pageIndex, spec } of items) createAnnotation(doc, pageIndex, spec);
  },
  updateAnnotation,
  deleteAnnotation,
  addReply,
  addLink,
  markTextRedaction,
  markAreaRedaction,
  attach(doc: PdfDocument, files: { name: string; bytes: Uint8Array; description?: string }[]) {
    for (const { name, bytes, description } of files) addAttachment(doc, name, bytes, description);
  },
  deleteAttachment,
  writeBookmarks,
  writePdfInfo,
  clearMetadata,
  encryptDocument,
};
export type EditName = keyof typeof edits;
export type EditArgs<Name extends EditName> =
  Parameters<(typeof edits)[Name]> extends [unknown, ...infer Args] ? Args : never;

/** `args` are the `EditArgs` of `name`, as `runEdit` asks for them. */
export const applyEdit = (doc: PdfDocument, name: EditName, ...args: unknown[]) =>
  (edits[name] as (doc: PdfDocument, ...args: unknown[]) => unknown)(doc, ...args);

const move = onDocument(movePages);
const reorder: Operation<[order: number[], encrypted: boolean]> = async (
  bytes,
  password,
  order,
  encrypted,
) => {
  if (!encrypted) return reorderPages(bytes, order);
  return order.some((from, to) => from !== to) ? move(bytes, password, order) : bytes;
};

const crop = (
  doc: PdfDocument,
  indices: number[],
  margins: Parameters<typeof cropPages>[2] | null,
) => (margins ? cropPages(doc, indices, margins) : clearCropBox(doc, indices));

/** `ranges` as PDFs of their own, in a ZIP under `names`; without names the first alone. */
const extract: Operation<[ranges: number[][], names?: string[]]> = async (
  bytes,
  password,
  ranges,
  names,
) => {
  const files = await splitByRanges(bytes, ranges, password);
  if (!names) return files[0]!;
  const entries: Record<string, Uint8Array> = {};
  names.forEach((name, k) => {
    // the ranges 1-3 and 1,3 share a name, as two equal ones do
    let free = name;
    for (let n = 2; free in entries; n++) free = name.replace(/\.pdf$/, () => `-${n}.pdf`);
    entries[free] = files[k]!;
  });
  return zipSync(entries, { level: 0 });
};

/** Applies the marks, after marking `areas`: on a document of its own, so none is half redacted. */
const redact: Operation<
  [
    rasterizePages: boolean,
    areas: { index: number; rect: Rect }[],
    signal?: AbortSignal,
    progress?: () => void,
  ],
  RedactedTexts
> = async (bytes, password, rasterizePages, areas, _signal, progress) => {
  const doc = await openToWrite(bytes, password);
  try {
    for (const { index, rect } of areas) markAreaRedaction(doc, index, rect);
    const terms = [...redactedText(doc)];
    const applied = await applyRedactions(doc, { rasterizePages, encodeJpeg, progress });
    const { pictures, removed } = applied;
    return { bytes: applied.pages.length ? doc.save() : bytes, pictures, removed, terms };
  } finally {
    doc.dispose();
  }
};

/** The assistant's; its code is not in the opening. */
const redactTexts: Operation<
  [targets: RedactionTarget[], signal?: AbortSignal, progress?: () => void],
  RedactedTexts
> = async (bytes, password, targets, _signal, progress) => {
  const { redactExactTexts } = await import('../../engine/pdfdoc/page-tools-redaction');
  return redactExactTexts(bytes, targets, password, encodeJpeg, progress);
};

const clean: Operation<[signal?: AbortSignal], CleanCopy> = async (bytes) =>
  (await import('../../engine/pdfdoc/clean-copy')).cleanPdf(bytes);

const accessibility: Operation<[fix: AccessibilityFix]> = async (bytes, password, fix) => {
  const { fixAccessibility } = await import('../../engine/pdfdoc/accessibility-fix');
  const doc = await PdfDocument.open(bytes, password);
  try {
    return (await fixAccessibility(doc, fix)) ?? bytes;
  } finally {
    doc.dispose();
  }
};

const readTexts: Operation<[signal?: AbortSignal, progress?: () => void], PdfTexts> = async (
  bytes,
  password,
  _signal,
  progress,
) => {
  const { readPdfTexts } = await import('../../engine/translate');
  const doc = await openToWrite(bytes, password);
  try {
    return readPdfTexts(doc, undefined, progress);
  } finally {
    doc.dispose();
  }
};

/** `fonts`: the page's address, for a worker, which has no fonts yet; `unlock`: without protection. */
const writeTexts: Operation<
  [
    texts: Record<string, string>,
    lang: string,
    fonts: string,
    unlock: boolean,
    signal?: AbortSignal,
    progress?: () => void,
  ],
  WrittenTexts
> = async (bytes, password, texts, lang, fonts, unlock, _signal, progress) => {
  const { writePdfTexts } = await import('../../engine/translate');
  if (typeof document === 'undefined')
    (await import('../../web/fonts')).configureFonts(undefined, fonts);
  let doc = await openToWrite(bytes, password);
  try {
    if (unlock && isEncrypted(doc)) {
      const open = doc.save({ withoutSecurity: true });
      doc.dispose();
      doc = await openToWrite(open);
    }
    return await writePdfTexts(doc, texts, lang, progress);
  } finally {
    doc.dispose();
  }
};

/** What a worker, which has no page to ask, needs for the letters and dates of a mark. */
interface PageSettings {
  /** the page's address, for the fonts */
  fonts: string;
  cjk: CjkRegion;
  region: string;
}

/** The same bytes when there is no such decoration to remove. */
const decorate: Operation<
  [edit: DecorationEdit, page: PageSettings, signal?: AbortSignal, progress?: () => void]
> = async (bytes, password, edit, page, _signal, progress) => {
  const { decorate } = await import('../../engine/pdfium/decorate');
  if (typeof document === 'undefined') {
    (await import('../../web/fonts')).configureFonts(undefined, page.fonts);
    setCjkRegion(page.cjk);
    setRegionMark('region', page.region);
  }
  const doc = await openToWrite(bytes, password);
  try {
    return (await decorate(doc, edit, progress)) ?? bytes;
  } catch (error) {
    // the class does not reach the page from a worker
    if (error instanceof FallbackFontError)
      throw new PdfError(
        error.reason === 'download' ? 'FONT_DOWNLOAD' : 'FONT_COVERAGE',
        error.message,
      );
    throw error;
  } finally {
    doc.dispose();
  }
};

const operations = {
  edit: onDocument(applyEdit),
  rotate: onDocument(rotatePages),
  delete: onDocument(deletePages),
  replace: onDocument(replacePages),
  extract,
  reorder,
  crop: onDocument(crop),
  duplicate: onDocument(duplicatePages),
  insert: onDocument(insertPieces),
  pageSize: onDocument(scalePagesToPaper),
  flatten: onDocument(flattenForms, openToWrite),
  nup: (bytes, password, options: NupOptions, signal?: AbortSignal) =>
    createNup(bytes, options, password, signal),
  splitGrid: (bytes, password, count: GridCount, signal?: AbortSignal) =>
    createGridSplit(bytes, count, password, signal),
  accessibility,
  redact,
  redactTexts,
  clean,
  readTexts,
  writeTexts,
  decorate,
} satisfies Record<
  string,
  Operation<never[], Uint8Array | RedactedTexts | CleanCopy | PdfTexts | WrittenTexts>
>;

export type OperationName = keyof typeof operations;
/** Those that can take minutes, whatever the size of the file; they take a signal and `progress`. */
export const LONG: readonly OperationName[] = [
  'nup',
  'splitGrid',
  'redact',
  'redactTexts',
  'clean',
  'readTexts',
  'writeTexts',
  'decorate',
];
export type OperationArgs<Name extends OperationName> =
  Parameters<(typeof operations)[Name]> extends [unknown, unknown, ...infer Args] ? Args : never;
export type OperationResult<Name extends OperationName> = Awaited<
  ReturnType<(typeof operations)[Name]>
>;

export interface OperationCall {
  name: OperationName;
  bytes: Uint8Array;
  password: string | undefined;
  args: unknown[];
}

export const operate = <Name extends OperationName>(
  { name, bytes, password, args }: OperationCall & { name: Name },
  progress?: () => void,
): Promise<OperationResult<Name>> =>
  (operations[name] as unknown as Operation<unknown[], OperationResult<Name>>)(
    bytes,
    password,
    ...args,
    ...(progress && LONG.includes(name) ? [undefined, progress] : []),
  );
