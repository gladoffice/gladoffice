// SPDX-License-Identifier: Apache-2.0
/**
 * A batch of PDF ops on a file's bytes, without the editor (docs/spec/pdf-agent.md, Command
 * line and MCP): each op is checked as the in-app tool checks it, then runs the engine
 * function the user's command runs. The batch is atomic: the first rejected op returns its
 * failure and nothing else.
 */
import { didYouMean, unknownFieldOf, type OpFailure } from '@gladoffice/platform/op-catalog';
import type { OcrAssets } from '@gladoffice/ocr';
import { en } from '../locales/en';
import { isSigned, saveDocument } from '../app/document/saveDocument';
import { SIGNED_METADATA } from '../engine/pdfium/metadata';
import { fieldFillProblem } from '../app/ai/form-fill';
import { schemaProblem } from '../app/ai/op-schema';
import {
  MAX_PAGE_ARGUMENTS,
  PDF_PAGE_TOOL_CATALOG,
  preparePdfPageOperation,
} from '../app/ai/page-operation-catalog';
import { MAX_OUTPUTS } from '../app/ai/page-file-tools';
import { isPdfError } from '../engine/errors';
import { COMPRESS_PRESETS } from '../app/document/compress-presets';
import { compressDocument, type JpegEncoder } from '../engine/pdfium/compress';
import { createBlankDocument } from '../engine/pdfium/create';
import { boxedCharacters, FallbackFontError, resetFallbackFonts } from '../engine/fonts/fallback';
import type { PdfDocument } from '../engine/pdfium/document';
import { openToWrite } from '../engine/text/pdfdoc/prepareForEditing';
import { drawUndrawnText } from '../engine/pdfium/undrawn-text';
import { pageHasText } from '../engine/pdfium/page-content';
import type { ImageSource } from '../engine/pdfium/objects';
import { canModifyDocument, isEncrypted, userPermissions } from '../engine/pdfium/security';
import {
  allFields,
  flattenForms,
  readFields,
  resetFields,
  setFieldValue,
  typedValue,
  type FieldInput,
} from '../engine/pdfium/forms';
import {
  chunkRanges,
  deletePages,
  extractPageRanges,
  extractPages,
  importFilePages,
  replacePages,
  rotatePages,
} from '../engine/pdfium/pages';
import { movePages, reorderPages } from '../engine/pdfdoc/reorder';
import { readFormScripts } from '../engine/forms/scripts';
import { writePdfInfo, type PdfInfo } from '../engine/pdfium/info';
import { PDF_INFO_OP, pdfInfoPatch } from '../app/ai/info-op';
import { pdfHeadlessOps, pdfOpUsage, type PdfHeadlessOp } from './catalog';
import { FIRST_PAGE_OPS, reopenSaved, runEditOp, runPageTool } from './edit-ops';
import { findTextPlaces, placesNote } from '../engine/pdfium/text-places';
import { applyMarks, MARKING_OPS, REDACTION_EXECUTORS, type RedactionMark } from './redact';
import { openPdfForExport } from './convert';
import { keptNote, overflowNote } from '../app/ai/translate-op';
import { Rejected, plural } from './rejected';
import { readAttachment } from '../engine/pdfium/attachments';
import { extractImages } from '../engine/convert/extractImages';
import {
  attachFile,
  attachmentIndex,
  extractProblem,
  imageOptions,
  removeAttachment,
} from '../app/ai/attachment-tools';

/** A suffix and extension for a file named in the PDF: the name is untrusted, never a path. */
function safeName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return {
    stem: (dot > 0 ? name.slice(0, dot) : name).replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 80),
    ext: /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'bin',
  };
}

export interface PdfApplyEnv {
  password?: string;
  /** The bytes of a PDF an op names by path (`pdf_pages_insert_file`). */
  readFile(path: string): Uint8Array | Promise<Uint8Array>;
  /** The bytes of any file an op names by path (`pdf_attachment_add`). */
  readAttachment?(path: string): Uint8Array | Promise<Uint8Array>;
  /** The pixels of a picture an op names by path (`pdf_signature_place`, `pdf_watermark_add`). */
  readPicture?(path: string): Promise<ImageSource>;
  /** how many pages one batch may decorate; `MAX_PAGE_ARGUMENTS` when absent */
  decorationPages?: number;
  /** The PDF's file name, for the `{file}` macro of headers and footers. */
  fileName?: string;
  /** The region that writes their `{date}` and `{time}`; the computer's when absent. */
  region?: string;
  /** A local browser's JPEG encoder, for `pdf_compress` and a redacted scan. */
  encodeJpeg?: JpegEncoder;
  /** The author of new notes, markup and replies; "AI" when absent. */
  author?: string;
  /** `pdf_ocr`'s recognizer files for `langs`, fetched on first use; absent, the op is refused. */
  ocrAssets?(langs: string[]): Promise<OcrAssets>;
  /** At most this many OCR workers; the OCR's own rule when absent. */
  ocrWorkers?: number | undefined;
  /** Stops the batch before its next op, and `pdf_ocr` at once. */
  signal?: AbortSignal;
}

/** The fields whose scripts a headless fill leaves unrun, as `name (calculation)`. */
function unrunScripts(doc: PdfDocument): string[] {
  return [...readFormScripts(doc).fields.values()].flatMap((field) => [
    ...(field.calculate ? [`${field.name} (calculation)`] : []),
    ...(field.validate ? [`${field.name} (validation)`] : []),
  ]);
}

/** A file an op made beside the edited one: `<name><suffix>.<ext>`. */
export interface PdfOutputFile {
  op: number;
  suffix: string;
  /** default `pdf` */
  ext?: string;
  /** One-based pages of the document as the op saw it. */
  pages: number[];
  bytes: Uint8Array;
}

export type PdfApplyResult =
  | {
      ok: true;
      /** The edited PDF; null when no op changed it (extract and split only). */
      bytes: Uint8Array | null;
      pageCount: number;
      records: string[];
      outputs: PdfOutputFile[];
      warnings: { code: string; message: string }[];
    }
  | { ok: false; failure: OpFailure };

/** Why a pdf_metadata_set input is refused, or null. */
const infoProblem = (input: Record<string, unknown>): string | null => {
  const patch = pdfInfoPatch(input);
  return typeof patch === 'string' ? patch : null;
};

/** Zero-based indexes of one-based `pages`, refused past the end of a `count`-page PDF. */
function indexes(pages: number[], count: number, what = 'this PDF'): number[] {
  const outside = pages.find((page) => page > count);
  if (outside !== undefined)
    throw new Rejected(
      `page ${outside} is past the end: ${what} has ${plural(count, 'page')}`,
      'out_of_range',
      {
        valid_range: [1, count],
      },
    );
  return pages.map((page) => page - 1);
}

/** The bytes and page count of the PDF an op names by path. */
async function otherPdf(path: string, env: PdfApplyEnv) {
  let bytes: Uint8Array;
  try {
    bytes = await env.readFile(path);
  } catch (err) {
    throw new Rejected(`cannot read ${path}: ${(err as Error).message}`);
  }
  // its pages are copied out of it: the source must allow copying
  try {
    const other = await openPdfForExport(bytes);
    const count = other.pageCount;
    other.dispose();
    return { bytes, count };
  } catch (err) {
    throw new Rejected(
      (err as { code?: string }).code === 'UNSUPPORTED'
        ? `${path}: ${(err as Error).message}`
        : `${path} is not a PDF that opens without a password`,
    );
  }
}

export interface PdfApplyState {
  doc: PdfDocument;
  /** whether any op changed the PDF */
  edited: boolean;
  redacted: Set<string>;
  /** what redaction ops asked for and has not been applied yet, in one go with the next one's */
  marks: RedactionMark[];
  decorationPagesLeft: number;
  /** the file as it was read; null for a new PDF */
  input: Uint8Array | null;
}
type State = PdfApplyState;

type Executor = (
  input: Record<string, unknown>,
  state: State,
  env: PdfApplyEnv,
  out: { outputs: PdfOutputFile[]; warnings: { code: string; message: string }[]; index: number },
) => Promise<string>;

const EXECUTORS: Partial<Record<string, Executor>> = {
  ...REDACTION_EXECUTORS,
  async pdf_fields_set(input, state, _env, out) {
    const { doc } = state;
    const [index] = indexes([input.page as number], doc.pageCount);
    const name = input.name as string;
    const value = input.value as FieldInput;
    const field = readFields(doc, index!).find((item) => item.index === input.fieldIndex);
    const problem = fieldFillProblem(field, name, value);
    if (problem) {
      // the field list is content: only where pdf_read would show it (copy allowed)
      const listed = problem.code === 'missing' && userPermissions(doc).copy;
      const here = listed
        ? readFields(doc, index!).map((item) => `${item.index} ${item.name}`)
        : [];
      throw new Rejected(
        problem.message,
        problem.code === 'missing' ? 'target_not_found' : 'op_rejected',
        listed ? { available: here.slice(0, 50) } : {},
      );
    }
    const at = input.fieldIndex as number;
    setFieldValue(doc, index!, at, typedValue(doc, index!, at, value));
    state.edited = true;
    // as in the app before the user allows a document's scripts (pdf-agent.md, Command line)
    const scripted = out.warnings.some((w) => w.code === 'form_scripts_not_run')
      ? []
      : unrunScripts(doc);
    if (scripted.length)
      out.warnings.push({
        code: 'form_scripts_not_run',
        message: `op ${out.index}: form scripts run only in the GladOffice app, after the user allows them; these did not run, so calculated fields keep their old values and values were not validated: ${scripted.join(', ')}`,
      });
    return `filled ${JSON.stringify(name)} on page ${index! + 1}`;
  },
  async pdf_fields_reset(_input, state, _env, out) {
    if (!allFields(state.doc).length)
      out.warnings.push({
        code: 'no_form_fields',
        message: `op ${out.index}: the PDF has no form fields to reset`,
      });
    resetFields(state.doc);
    state.edited = true;
    return 'reset the form';
  },
  async pdf_fields_flatten(_input, state, _env, out) {
    const fields = allFields(state.doc).length;
    if (!fields) {
      out.warnings.push({
        code: 'no_form_fields',
        message: `op ${out.index}: the PDF has no form fields; nothing was flattened`,
      });
      return 'flattened nothing';
    }
    await flattenForms(state.doc);
    state.edited = true;
    return `flattened ${plural(fields, 'form field')} into the pages; comments stay editable`;
  },
  // the Info, as the in-app tool writes it; ModDate stays, so a batch gives the same bytes
  async [PDF_INFO_OP](input, state) {
    if (!canModifyDocument(state.doc))
      throw new Rejected('The owner password is required to modify this PDF');
    const info = pdfInfoPatch(input) as PdfInfo;
    writePdfInfo(state.doc, info);
    state.edited = true;
    return `set the Info (${Object.keys(info).join(', ')})`;
  },
  async pdf_texts_write(input, state, env, out) {
    if (state.edited)
      throw new Rejected('pdf_texts_write comes first in its batch: the ids are those of the file');
    const { writePdfTexts } = await import('../engine/translate');
    const { texts, lang } = input as { texts: Record<string, string>; lang: string };
    const { bytes, count, overflow, kept } = await writePdfTexts(state.doc, texts, lang);
    await reopenSaved(state, env, bytes);
    if (overflow.length)
      out.warnings.push({
        code: 'text_overflow',
        message: `op ${out.index}: ${overflowNote(overflow)}`,
      });
    if (kept.length)
      out.warnings.push({ code: 'text_kept', message: `op ${out.index}: ${keptNote(kept)}` });
    return `wrote ${plural(count, 'text')} in ${lang}`;
  },
  async pdf_compress(input, state, env, out) {
    // as the app, measured against the file as stored: a full rewrite alone may shrink it
    const before = !state.edited && state.input ? state.input : saveDocument(state.doc);
    const options = {
      removeMetadata: input.removeMetadata === true,
      flattenAnnotations: input.flattenAnnotations === true,
    };
    if (options.removeMetadata && isSigned(state.doc)) throw new Rejected(SIGNED_METADATA);
    await compressDocument(
      state.doc,
      { ...COMPRESS_PRESETS[input.quality as keyof typeof COMPRESS_PRESETS], ...options },
      env.encodeJpeg,
    );
    const after = saveDocument(state.doc).length;
    // as the Compress command: a result that is not smaller is dropped unless it removes or flattens
    if (after < before.length || options.removeMetadata || options.flattenAnnotations) {
      state.edited = true;
      return `compressed the PDF from ${before.length} to ${after} bytes`;
    }
    state.doc.dispose();
    state.doc = await openToWrite(before, env.password);
    out.warnings.push({
      code: 'not_smaller',
      message: `op ${out.index}: the compressed PDF was not smaller; kept it as it was`,
    });
    return `kept the PDF (${before.length} bytes): compressing did not make it smaller`;
  },
  async pdf_ocr(input, state, env, out) {
    if (!env.ocrAssets) throw new Rejected('text recognition is not available here');
    const langs = (input.languages as string[] | undefined) ?? ['eng'];
    const pages = input.pages
      ? indexes(input.pages as number[], state.doc.pageCount)
      : Array.from({ length: state.doc.pageCount }, (_, i) => i);
    const skip = input.skipPagesWithText !== false;
    const todo = skip ? pages.filter((page) => !pageHasText(state.doc, page)) : pages;
    const skipped = pages.length - todo.length;
    // language data is fetched only for a page to read: a PDF with text needs none
    if (!todo.length) return `nothing changed: ${plural(skipped, 'page')} already had text`;
    // the caller may load the recognizer its own way first (the command line under jsdom)
    const assets = await env.ocrAssets(langs);
    const { ocrPages } = await import('../engine/ocr');
    const { signal, ocrWorkers: workers } = env;
    const r = await ocrPages(state.doc, todo, {
      assets,
      langs,
      skipPagesWithText: false,
      signal,
      workers,
    });
    if (r.pagesFailed)
      out.warnings.push({
        code: 'pages_not_read',
        message: `op ${out.index}: ${plural(r.pagesFailed, 'page')} could not be read`,
      });
    state.edited = true;
    return `recognized ${plural(r.words, 'word')} on ${plural(r.pagesProcessed, 'page')}${skipped ? `; ${plural(skipped, 'page')} already had text` : ''}${r.pagesFailed ? `; ${plural(r.pagesFailed, 'page')} could not be read` : ''}`;
  },
  async pdf_pages_insert_file(input, state, env) {
    const { doc } = state;
    const after = input.after as number;
    if (after > doc.pageCount)
      throw new Rejected(
        `after ${after} is past the end: this PDF has ${plural(doc.pageCount, 'page')}`,
        'out_of_range',
        {
          valid_range: [0, doc.pageCount],
        },
      );
    const path = input.file as string;
    const { bytes, count } = await otherPdf(path, env);
    const picked = input.pages ? indexes(input.pages as number[], count, path) : undefined;
    const inserted = await importFilePages(doc, bytes, after, picked, undefined, path);
    await reopenSaved(state, env);
    return `inserted ${plural(inserted, 'page')} of ${path} after page ${after}`;
  },
  async pdf_pages_replace(input, state, env) {
    const targets = indexes(input.pages as number[], state.doc.pageCount);
    const path = input.file as string;
    const { bytes, count } = await otherPdf(path, env);
    const picked = input.sourcePages
      ? indexes(input.sourcePages as number[], count, path)
      : undefined;
    await replacePages(state.doc, targets, bytes, picked);
    await reopenSaved(state, env);
    return `replaced ${plural(targets.length, 'page')} with ${plural(picked?.length ?? count, 'page')} of ${path}`;
  },
  async pdf_pages_extract(input, state, _env, out) {
    const pages = input.pages as number[];
    const bytes = await extractPages(state.doc, indexes(pages, state.doc.pageCount));
    out.outputs.push({ op: out.index, suffix: '-pages', pages: [...pages], bytes });
    return `extracted ${plural(pages.length, 'page')}`;
  },
  async pdf_attachment_add(input, state, env) {
    const path = input.file as string;
    if (!env.readAttachment) throw new Rejected('files cannot be read here');
    let bytes: Uint8Array;
    try {
      bytes = await env.readAttachment(path);
    } catch (err) {
      throw new Rejected(`cannot read ${path}: ${(err as Error).message}`);
    }
    const name = (input.name as string | undefined) ?? path.split(/[\\/]/).pop()!;
    attachFile(state.doc, name, bytes, (input.description as string | undefined) ?? '');
    state.edited = true;
    return `attached ${JSON.stringify(name)} (${bytes.length} bytes)`;
  },
  async pdf_attachment_remove(input, state) {
    removeAttachment(state.doc, input.name as string);
    state.edited = true;
    return `removed the attached file ${JSON.stringify(input.name)}`;
  },
  async pdf_extract(input, state, _env, out) {
    const problem = extractProblem(input);
    if (problem) throw new Rejected(problem);
    if (input.what === 'attachment') {
      const name = input.name as string;
      const bytes = readAttachment(state.doc, attachmentIndex(state.doc, name));
      const { stem, ext } = safeName(name);
      out.outputs.push({ op: out.index, suffix: `-${stem}`, ext, pages: [], bytes });
      return `saved the attached file ${JSON.stringify(name)}`;
    }
    const pages = input.pages ? indexes(input.pages as number[], state.doc.pageCount) : undefined;
    const images = await extractImages(state.doc, pages, undefined, {
      ...imageOptions(input),
      max: MAX_IMAGES,
    });
    if (images.length > MAX_IMAGES)
      throw new Rejected(
        `the pages have more than ${MAX_IMAGES} images, the most a batch writes: give fewer pages, or skipSmall and dedupe`,
      );
    for (const image of images) {
      const { stem, ext } = safeName(image.name);
      out.outputs.push({
        op: out.index,
        suffix: `-${stem}`,
        ext,
        pages: [image.pageIndex + 1],
        bytes: image.bytes,
      });
    }
    return `extracted ${plural(images.length, 'image')}`;
  },
  async pdf_pages_split(input, state, _env, out) {
    const { doc } = state;
    if ((input.every === undefined) === (input.ranges === undefined))
      throw new Rejected('pass either every or ranges');
    const ranges =
      input.every !== undefined
        ? chunkRanges(doc.pageCount, input.every as number)
        : (input.ranges as { first: number; last: number }[]).map(({ first, last }) => {
            const [a, b] = indexes([first, last], doc.pageCount);
            if (a! > b!) throw new Rejected(`range ${first}-${last}: first must be <= last`);
            return Array.from({ length: b! - a! + 1 }, (_, k) => a! + k);
          });
    if (ranges.length > MAX_OUTPUTS)
      throw new Rejected(
        `that makes ${ranges.length} parts; a split makes at most ${MAX_OUTPUTS}: give a larger every, or split in several batches`,
      );
    const parts = await extractPageRanges(doc, ranges);
    ranges.forEach((range, k) =>
      out.outputs.push({
        op: out.index,
        suffix: `-${range[0]! + 1}-${range.at(-1)! + 1}`,
        pages: range.map((i) => i + 1),
        bytes: parts[k]!,
      }),
    );
    return `split into ${plural(ranges.length, 'part')}`;
  },
};

/** The page tools, prepared by the app's own decoder. */
async function pageOp(
  name: string,
  input: Record<string, unknown>,
  state: State,
  env: PdfApplyEnv,
  out: { outputs: PdfOutputFile[]; index: number },
) {
  const prepared = preparePdfPageOperation(name, input, state.doc.pageCount);
  if (!prepared.ok) {
    const count = state.doc.pageCount;
    const past = /exceeds the captured document page count/.test(prepared.error.message);
    const unknown = unknownFieldOf(prepared.error.message);
    throw new Rejected(
      past
        ? `a page number is past the end: this PDF has ${plural(count, 'page')}`
        : prepared.error.message,
      past ? 'out_of_range' : unknown ? 'unknown_field' : 'op_rejected',
      past ? { valid_range: [1, count] } : (unknown ?? {}),
    );
  }
  const operation = prepared.operation;
  switch (operation.kind) {
    case 'rotate':
      rotatePages(state.doc, operation.indices, operation.quarterTurns);
      state.edited = true;
      return `rotated ${plural(operation.indices.length, 'page')}`;
    case 'delete':
      deletePages(state.doc, operation.indices);
      state.edited = true;
      return `deleted ${plural(operation.indices.length, 'page')}`;
    case 'reorder':
    case 'reverse': {
      // the Reorder command rewrites the page tree of the saved bytes; Reverse is a reorder
      const count = state.doc.pageCount;
      const order =
        operation.kind === 'reorder'
          ? operation.order
          : Array.from({ length: count }, (_, i) => count - 1 - i);
      if (isEncrypted(state.doc)) movePages(state.doc, order);
      else {
        const bytes = await reorderPages(saveDocument(state.doc), order);
        state.doc.dispose();
        state.doc = await openToWrite(bytes, env.password);
      }
      state.edited = true;
      return operation.kind === 'reorder' ? 'reordered the pages' : 'reversed the pages';
    }
    default: {
      const done = await runPageTool(operation, state, env, out);
      if (done === undefined) throw new Rejected(`${name} is not available here`);
      return done;
    }
  }
}

function failure(index: number, op: string, err: unknown, def?: PdfHeadlessOp): OpFailure {
  const usage = def ? { usage: pdfOpUsage(def) } : {};
  if (err instanceof Rejected)
    return { index, op, error: err.message, reason: err.reason, ...usage, ...err.extra };
  const message =
    err instanceof FallbackFontError && err.reason === 'coverage'
      ? `The text could not render these characters: ${err.characters}.`
      : isPdfError(err)
        ? err.message
        : ((err as Error)?.message ?? String(err));
  return { index, op, error: message, reason: 'op_rejected', ...usage };
}

/** The most images one pdf_extract writes. */
const MAX_IMAGES = 500;

/** what each permission lets the user do, for a refusal */
const NEED_WORDS = {
  modify: 'changes',
  copy: 'copying its content',
  annotate: 'annotations',
  fillForms: 'filling its fields',
  assemble: 'turning, adding, deleting or moving its pages',
};

const NO_PAGES =
  'this new PDF has no pages yet: give it pages first with pdf_pages_insert_blank or pdf_pages_insert_file';

let runs = 0;

/**
 * Run `ops` on the PDF `bytes`, in order, as one batch; null `bytes` starts a new PDF with
 * no pages, which the batch must give pages (docs/spec/pdf-agent.md, A new PDF).
 */
export async function applyPdfOps(
  bytes: Uint8Array | null,
  ops: readonly unknown[],
  env: PdfApplyEnv,
): Promise<PdfApplyResult> {
  // A run embeds only its own document's glyphs (fonts.md, PDF editor); a reset during
  // another run (the MCP server's calls may overlap) would drop the subsets it is drawing with.
  if (runs++ === 0) resetFallbackFonts();
  try {
    return await applyOps(bytes, ops, env);
  } finally {
    runs--;
  }
}

async function applyOps(
  bytes: Uint8Array | null,
  ops: readonly unknown[],
  env: PdfApplyEnv,
): Promise<PdfApplyResult> {
  const catalog = pdfHeadlessOps();
  const names = catalog.map((def) => def.tool.name);
  const state: State = {
    doc: await openToWrite(bytes ?? (await createBlankDocument(0)), env.password),
    edited: false,
    redacted: new Set(),
    marks: [],
    decorationPagesLeft: env.decorationPages ?? MAX_PAGE_ARGUMENTS,
    input: bytes,
  };
  const records: string[] = [];
  const out = {
    outputs: [] as PdfOutputFile[],
    warnings: [] as { code: string; message: string }[],
    index: 0,
  };
  /** Applies the marks that wait; the failure of the op whose mark was refused. */
  const applyWaiting = async (): Promise<OpFailure | undefined> => {
    const refused = await applyMarks(state, env, out);
    if (!refused) return undefined;
    const { op } = ops[refused.op] as { op: string };
    const def = catalog.find((candidate) => candidate.tool.name === op);
    return failure(refused.op, op, refused.error, def);
  };
  try {
    for (const [index, raw] of ops.entries()) {
      env.signal?.throwIfAborted();
      out.index = index;
      const op =
        raw && typeof raw === 'object' && typeof (raw as { op?: unknown }).op === 'string'
          ? (raw as { op: string }).op
          : '';
      const def = catalog.find((candidate) => candidate.tool.name === op);
      if (!def) {
        const suggestion = op ? didYouMean(op, names) : undefined;
        return {
          ok: false,
          failure: {
            index,
            op: op || '(none)',
            error: op ? `unknown op "${op}"` : 'every op needs "op" with an op name',
            reason: 'unknown_op',
            supported: names,
            ...(suggestion ? { did_you_mean: suggestion } : {}),
          },
        };
      }
      const { op: _op, ...input } = raw as Record<string, unknown>;
      const refused = MARKING_OPS.includes(op) ? undefined : await applyWaiting();
      if (refused) return { ok: false, failure: refused };
      try {
        const execute = EXECUTORS[op];
        const pageTool = PDF_PAGE_TOOL_CATALOG.some((tool) => tool.name === op);
        // the Info op is checked by the shared check, which says why a field is refused;
        // the page tools by their own decoder
        const problem = pageTool
          ? null
          : op === PDF_INFO_OP
            ? infoProblem(input)
            : schemaProblem(input, def.tool.inputSchema as Record<string, unknown>);
        if (problem) {
          const unknown = unknownFieldOf(problem);
          throw new Rejected(problem, unknown ? 'unknown_field' : 'op_rejected', unknown ?? {});
        }
        if (!state.doc.pageCount && !FIRST_PAGE_OPS.includes(op)) throw new Rejected(NO_PAGES);
        // the redaction ops say why themselves (redact.ts)
        const missing =
          def.group === 'redaction'
            ? undefined
            : def.needs.find((need) => !userPermissions(state.doc)[need]);
        if (missing)
          throw new Rejected(
            `this PDF does not allow ${NEED_WORDS[missing]} without the owner password`,
          );
        records.push(
          execute
            ? await execute(input, state, env, out)
            : pageTool
              ? await pageOp(op, input, state, env, out)
              : (await runEditOp(op, input, state, env))!,
        );
        await drawUndrawnText(state.doc);
      } catch (err) {
        return { ok: false, failure: failure(index, op, err, def) };
      }
    }
    const refused = await applyWaiting();
    if (refused) return { ok: false, failure: refused };
    if (!state.doc.pageCount) {
      const last = ops.length - 1;
      const op = String((ops[last] as { op?: unknown } | undefined)?.op ?? '(none)');
      return { ok: false, failure: failure(last, op, new Rejected(NO_PAGES)) };
    }
    // only now: a later op of the batch may have taken the text out there too
    const places = await findTextPlaces(state.doc, state.redacted);
    if (places.length)
      out.warnings.push({ code: 'redacted_text_elsewhere', message: placesNote(places) });
    const boxed = boxedCharacters();
    if (boxed)
      out.warnings.push({
        code: 'font_missing',
        message: `GladOffice Rare Han, the font for rare Chinese characters, is not on this computer and may not be downloaded: ${boxed} drawn as □`,
      });
    if (state.edited && isSigned(state.doc))
      out.warnings.push({ code: 'save_notice', message: en['app.signedSaveKeeps'] });
    return {
      ok: true,
      bytes: state.edited ? saveDocument(state.doc) : null,
      pageCount: state.doc.pageCount,
      records,
      outputs: out.outputs,
      warnings: out.warnings,
    };
  } finally {
    state.doc.dispose();
  }
}
