// SPDX-License-Identifier: Apache-2.0
/**
 * Redaction and metadata removal in a headless batch (docs/spec/pdf-agent.md, Command line
 * and MCP): the in-app tools' names and fields, the engine functions their commands run.
 * pdf_redact_text and pdf_redact_area mark, and those that follow one another in a batch are
 * applied together, as the first can make a page a picture without text;
 * pdf_redactions_apply applies the Redact marks already saved in the file. All three refuse
 * a signed source, and text redaction reopens its result to check that nothing outside the
 * phrases moved (redactExactTexts).
 */
import { PdfError } from '../engine/errors';
import type { JpegEncoder } from '../engine/pdfium/compress';
import type { PdfDocument } from '../engine/pdfium/document';
import { openToWrite } from '../engine/text/pdfdoc/prepareForEditing';
import type { Rect } from '../engine/pdfium/links';
import { clearMetadata, SIGNED_METADATA } from '../engine/pdfium/metadata';
import {
  applyRedactions,
  listRedactions,
  OFF_PAGE_AREA,
  onVisiblePage,
  redactedText,
} from '../engine/pdfium/redact';
import { picturesNote, removedNote, type Redacted } from '../engine/pdfium/text-places';
import { canModifyDocument, userPermissions } from '../engine/pdfium/security';
import { redactExactTexts, type RedactionTarget } from '../engine/pdfdoc/page-tools-redaction';
import { isSigned } from '../app/document/saveDocument';
import { PENDING_MARKS, SIGNED_REDACTION } from '../app/ai/redaction-tools';

interface BatchState {
  doc: PdfDocument;
  edited: boolean;
  /** what was redacted, looked for in the finished PDF (apply.ts) */
  redacted: Set<string>;
  marks: RedactionMark[];
}
/** What the op at `op` asked to redact. */
export type RedactionMark = RedactionTarget & { op: number };
type Env = { password?: string; encodeJpeg?: JpegEncoder };
type Warnings = { warnings: { code: string; message: string }[] };
type Run = (
  input: Record<string, unknown>,
  state: BatchState,
  env: Env,
  out: Warnings & { index: number },
) => Promise<string>;

const refuse = (message: string): never => {
  throw new PdfError('UNSUPPORTED', message);
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function pageIndex(page: number, doc: PdfDocument): number {
  if (page > doc.pageCount)
    refuse(`page ${page} is past the end: this PDF has ${plural(doc.pageCount, 'page')}`);
  return page - 1;
}

/**
 * The copies a redaction drops go only at save (scrub.ts): a later op of the batch that
 * copies a page from the live document would take them along, so continue from the save.
 */
async function reopenScrubbed(state: BatchState, env: { password?: string }): Promise<void> {
  const bytes = state.doc.save();
  state.doc.dispose();
  state.doc = await openToWrite(bytes, env.password);
  state.edited = true;
}

/** Which pages the op turned into pictures, by their one-based numbers then, and what else went. */
function tell(out: Warnings, pages: number[], removed: Redacted['removed']): void {
  const became = picturesNote(pages.map((page) => page + 1));
  if (became) out.warnings.push({ code: 'redacted_page_became_picture', message: became });
  const went = removedNote(removed);
  if (went) out.warnings.push({ code: 'redacted_fields_and_notes', message: went });
}

/** The checks every redaction makes first: owner access, an unsigned source. */
function redactable(doc: PdfDocument): void {
  // the in-app tools need modify and copy (agent-surface.ts), as here
  const { modify, copy } = userPermissions(doc);
  if (!modify || !copy)
    refuse("The PDF's permissions do not allow redaction: the owner password is required");
  if (isSigned(doc)) refuse(SIGNED_REDACTION);
}

/** The ops that only mark: `applyMarks` applies what the ones in a row asked for. */
export const MARKING_OPS = ['pdf_redact_text', 'pdf_redact_area'];

/** Applies the marks that wait; which op's was refused, and why. */
export async function applyMarks(
  state: BatchState,
  env: Env,
  out: Warnings,
): Promise<{ op: number; error: unknown } | undefined> {
  const marks = state.marks.splice(0);
  if (!marks.length) return;
  try {
    const done = await redactExactTexts(state.doc.save(), marks, env.password, env.encodeJpeg);
    tell(out, done.pictures, done.removed);
    for (const term of done.terms) state.redacted.add(term);
    state.doc.dispose();
    state.doc = await openToWrite(done.bytes, env.password);
    state.edited = true;
  } catch (error) {
    const refused = error instanceof PdfError && marks[error.detail as number];
    return { op: (refused || marks[0]!).op, error };
  }
}

export const REDACTION_EXECUTORS: Record<string, Run> = {
  async pdf_redact_text(input, state, _env, out) {
    redactable(state.doc);
    const targets = (input.targets ?? [{ page: input.page, find: input.find }]) as {
      page?: number;
      find?: string;
    }[];
    if (targets.some((target) => target.page === undefined || target.find === undefined))
      refuse('give page and find, or targets');
    if (input.targets && (input.page !== undefined || input.find !== undefined))
      refuse('give page and find, or targets, not both');
    const op = out.index;
    state.marks.push(
      ...targets.map(({ page, find }) => ({ op, index: pageIndex(page!, state.doc), find: find! })),
    );
    return `redacted ${plural(targets.length, 'phrase')}`;
  },
  async pdf_redact_area(input, state, _env, out) {
    const { doc } = state;
    redactable(doc);
    if (listRedactions(doc).length) refuse(PENDING_MARKS);
    const areas = input.areas as { page: number; rect: Rect }[];
    for (const { page, rect } of areas) {
      if (rect.left >= rect.right || rect.bottom >= rect.top)
        refuse('The rectangle needs left < right and bottom < top.');
      if (!onVisiblePage(doc, pageIndex(page, doc), rect)) refuse(OFF_PAGE_AREA);
      state.marks.push({ op: out.index, index: page - 1, area: rect });
    }
    return `redacted ${plural(areas.length, 'area')}`;
  },
  async pdf_redactions_apply(input, state, env, out) {
    const { doc } = state;
    redactable(doc);
    const count = listRedactions(doc).length;
    if (!count) refuse('There are no pending redaction marks.');
    for (const text of redactedText(doc)) state.redacted.add(text);
    const rasterizePages = input.rasterizePages === true;
    const applied = await applyRedactions(doc, { ...env, rasterizePages });
    tell(out, applied.pictures, applied.removed);
    await reopenScrubbed(state, env);
    return `applied ${plural(count, 'redaction mark')}`;
  },
  async pdf_metadata_remove(_input, state) {
    if (!canModifyDocument(state.doc)) refuse('The owner password is required to modify this PDF');
    if (isSigned(state.doc)) refuse(SIGNED_METADATA);
    clearMetadata(state.doc);
    state.edited = true;
    return 'removed the metadata';
  },
};
