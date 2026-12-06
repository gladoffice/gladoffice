// SPDX-License-Identifier: Apache-2.0
/**
 * A batch of PDF ops on a file's bytes, without the editor (docs/spec/pdf-agent.md, Command
 * line and MCP): each op is checked as the in-app tool checks it, then runs the engine
 * function the user's command runs. The batch is atomic: the first rejected op returns its
 * failure and nothing else.
 */
import { didYouMean, unknownFieldOf, type OpFailure } from '@gladoffice/platform/op-catalog';
import { saveDocument } from '../app/document/saveDocument';
import { fieldFillProblem } from '../app/ai/form-fill';
import { parseHexColor } from '@gladoffice/ui/color';
import { schemaProblem } from '../app/ai/op-schema';
import { MAX_PAGE_ARGUMENTS, preparePdfPageOperation } from '../app/ai/page-operation-catalog';
import { MAX_OUTPUTS } from '../app/ai/page-file-tools';
import { isPdfError } from '../engine/errors';
import { PdfDocument } from '../engine/pdfium/document';
import {
  addPageNumbers,
  addWatermark,
  type PageNumberPosition,
} from '../engine/pdfium/decorations';
import { canModifyDocument } from '../engine/pdfium/security';
import { FallbackFontError } from '../engine/fonts/fallback';
import {
  allFields,
  flattenForms,
  readFields,
  resetFields,
  setFieldValue,
} from '../engine/pdfium/forms';
import {
  chunkRanges,
  deletePages,
  extractPages,
  importPages,
  rotatePages,
} from '../engine/pdfium/pages';
import { reorderPages } from '../engine/pdfdoc/reorder';
import { writePdfInfo, type PdfInfo } from '../engine/pdfium/info';
import { PDF_INFO_OP, pdfInfoPatch } from '../app/ai/info-op';
import { REDACTION_EXECUTORS } from './redact';
import {
  ADD_NUMBERS,
  ADD_WATERMARK,
  pdfHeadlessOps,
  pdfOpUsage,
  type PdfHeadlessOp,
} from './catalog';

export interface PdfApplyEnv {
  password?: string;
  /** The bytes of a PDF an op names by path (`pdf_pages_insert_file`). */
  readFile(path: string): Uint8Array | Promise<Uint8Array>;
}

/** A PDF an op made beside the edited one: `<name><suffix>.pdf`. */
export interface PdfOutputFile {
  op: number;
  suffix: string;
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

class Rejected extends Error {
  constructor(
    message: string,
    readonly reason: OpFailure['reason'] = 'op_rejected',
    readonly extra: Partial<OpFailure> = {},
  ) {
    super(message);
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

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

interface State {
  doc: PdfDocument;
  /** whether any op changed the PDF */
  edited: boolean;
  decorationPagesLeft: number;
}

function decorationPages(input: Record<string, unknown>, state: State): number[] {
  const { doc } = state;
  if (!canModifyDocument(doc))
    throw new Rejected('The owner password is required to modify this PDF');
  const pages = input.pages ? [...new Set(input.pages as number[])] : undefined;
  const count = pages?.length ?? doc.pageCount;
  if (count > state.decorationPagesLeft)
    throw new Rejected(
      `Decorate at most ${MAX_PAGE_ARGUMENTS} pages per batch, counting each operation. Select fewer pages.`,
    );
  state.decorationPagesLeft -= count;
  return pages ? indexes(pages, doc.pageCount) : Array.from({ length: count }, (_, i) => i);
}

type Executor = (
  input: Record<string, unknown>,
  state: State,
  env: PdfApplyEnv,
  out: { outputs: PdfOutputFile[]; warnings: { code: string; message: string }[]; index: number },
) => Promise<string>;

const EXECUTORS: Partial<Record<string, Executor>> = {
  ...REDACTION_EXECUTORS,
  async [ADD_NUMBERS](input, state) {
    const pages = decorationPages(input, state);
    await addPageNumbers(state.doc, {
      pages,
      start: (input.start as number | undefined) ?? 1,
      position: (input.position as PageNumberPosition | undefined) ?? 'bottom-center',
      format: '{page}',
      margin: (input.marginPt as number | undefined) ?? 30,
      style: {
        font: 'Helvetica',
        size: (input.fontSizePt as number | undefined) ?? 10,
        color: { r: 0, g: 0, b: 0, a: 255 },
      },
    });
    state.edited = true;
    return `numbered ${plural(pages.length, 'page')}`;
  },
  async [ADD_WATERMARK](input, state) {
    const pages = decorationPages(input, state);
    try {
      await addWatermark(state.doc, {
        kind: 'text',
        position: 'center',
        pages,
        text: input.text as string,
        opacity: (input.opacity as number | undefined) ?? 0.25,
        rotation: (input.rotation as number | undefined) ?? 45,
        style: {
          font: 'Helvetica',
          size: (input.fontSizePt as number | undefined) ?? 48,
          color: { ...parseHexColor((input.color as string | undefined) ?? '#808080')!, a: 255 },
        },
      });
    } catch (error) {
      if (!(error instanceof FallbackFontError)) throw error;
      throw new Rejected(`The watermark could not render these characters: ${error.characters}.`);
    }
    state.edited = true;
    return `watermarked ${plural(pages.length, 'page')}`;
  },
  async pdf_fields_set(input, state) {
    const { doc } = state;
    const [index] = indexes([input.page as number], doc.pageCount);
    const name = input.name as string;
    const value = input.value as string | boolean | string[];
    const field = readFields(doc, index!).find((item) => item.index === input.fieldIndex);
    const problem = fieldFillProblem(field, name, value);
    if (problem) {
      const here = readFields(doc, index!).map((item) => `${item.index} ${item.name}`);
      throw new Rejected(
        problem.message,
        problem.code === 'missing' ? 'target_not_found' : 'op_rejected',
        problem.code === 'missing' ? { available: here.slice(0, 50) } : {},
      );
    }
    setFieldValue(doc, index!, input.fieldIndex as number, value);
    state.edited = true;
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
    if (!fields)
      out.warnings.push({
        code: 'no_form_fields',
        message: `op ${out.index}: the PDF has no form fields; other annotations were flattened`,
      });
    flattenForms(state.doc);
    state.edited = true;
    return `flattened ${plural(fields, 'form field')} and the other annotations into the pages`;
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
    let bytes: Uint8Array;
    try {
      bytes = await env.readFile(path);
    } catch (err) {
      throw new Rejected(`cannot read ${path}: ${(err as Error).message}`);
    }
    let count: number;
    try {
      const other = await PdfDocument.open(bytes);
      count = other.pageCount;
      other.dispose();
    } catch {
      throw new Rejected(`${path} is not a PDF that opens without a password`);
    }
    const picked = input.pages ? indexes(input.pages as number[], count, path) : undefined;
    const inserted = await importPages(doc, bytes, after, picked);
    state.edited = true;
    return `inserted ${plural(inserted, 'page')} of ${path} after page ${after}`;
  },
  async pdf_pages_extract(input, state, _env, out) {
    const pages = input.pages as number[];
    const bytes = await extractPages(state.doc, indexes(pages, state.doc.pageCount));
    out.outputs.push({ op: out.index, suffix: '-pages', pages: [...pages], bytes });
    return `extracted ${plural(pages.length, 'page')}`;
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
    for (const range of ranges) {
      const first = range[0]! + 1;
      const last = range.at(-1)! + 1;
      out.outputs.push({
        op: out.index,
        suffix: `-${first}-${last}`,
        pages: range.map((i) => i + 1),
        bytes: await extractPages(doc, range),
      });
    }
    return `split into ${plural(ranges.length, 'part')}`;
  },
};

/** The page tools, prepared by the app's own decoder. */
async function pageOp(
  name: string,
  input: Record<string, unknown>,
  state: State,
  env: PdfApplyEnv,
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
    case 'reorder': {
      // the Reorder command rewrites the page tree of the saved bytes
      const bytes = await reorderPages(saveDocument(state.doc), operation.order);
      state.doc.dispose();
      state.doc = await PdfDocument.open(bytes, env.password);
      state.edited = true;
      return 'reordered the pages';
    }
    default:
      throw new Rejected(`${name} is not available here`);
  }
}

function failure(index: number, op: string, err: unknown, def?: PdfHeadlessOp): OpFailure {
  const usage = def ? { usage: pdfOpUsage(def) } : {};
  if (err instanceof Rejected)
    return { index, op, error: err.message, reason: err.reason, ...usage, ...err.extra };
  const message = isPdfError(err) ? err.message : ((err as Error)?.message ?? String(err));
  return { index, op, error: message, reason: 'op_rejected', ...usage };
}

/** Run `ops` on the PDF `bytes`, in order, as one batch. */
export async function applyPdfOps(
  bytes: Uint8Array,
  ops: readonly unknown[],
  env: PdfApplyEnv,
): Promise<PdfApplyResult> {
  const catalog = pdfHeadlessOps();
  const names = catalog.map((def) => def.tool.name);
  const state: State = {
    doc: await PdfDocument.open(bytes, env.password),
    edited: false,
    decorationPagesLeft: MAX_PAGE_ARGUMENTS,
  };
  const records: string[] = [];
  const out = {
    outputs: [] as PdfOutputFile[],
    warnings: [] as { code: string; message: string }[],
    index: 0,
  };
  try {
    for (const [index, raw] of ops.entries()) {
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
      try {
        const execute = EXECUTORS[op];
        // the Info op is checked by the shared check, which says why a field is refused
        const problem = !execute
          ? null
          : op === PDF_INFO_OP
            ? infoProblem(input)
            : schemaProblem(input, def.tool.inputSchema as Record<string, unknown>);
        if (problem) {
          const unknown = unknownFieldOf(problem);
          throw new Rejected(problem, unknown ? 'unknown_field' : 'op_rejected', unknown ?? {});
        }
        records.push(
          execute ? await execute(input, state, env, out) : await pageOp(op, input, state, env),
        );
      } catch (err) {
        return { ok: false, failure: failure(index, op, err, def) };
      }
    }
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
