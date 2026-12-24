// SPDX-License-Identifier: Apache-2.0
/**
 * Redaction and metadata removal in a headless batch (docs/spec/pdf-agent.md, Command line
 * and MCP): the in-app tools' names and fields, the engine functions their commands run.
 * pdf_redact_text and pdf_redact_area mark and apply in one step, as in the app;
 * pdf_redactions_apply applies the Redact marks already saved in the file. All three refuse
 * a signed source, and text redaction reopens its result to check that nothing outside the
 * phrase moved (redactExactText).
 */
import { PdfError } from '../engine/errors';
import type { JpegEncoder } from '../engine/pdfium/compress';
import { PdfDocument } from '../engine/pdfium/document';
import type { Rect } from '../engine/pdfium/links';
import { clearMetadata, SIGNED_METADATA } from '../engine/pdfium/metadata';
import {
  applyRedactions,
  listRedactions,
  markAreaRedaction,
  OFF_PAGE_AREA,
  onVisiblePage,
  redactedText,
} from '../engine/pdfium/redact';
import { picturesNote, removedNote, type Redacted } from '../engine/pdfium/text-places';
import { canModifyDocument, userPermissions } from '../engine/pdfium/security';
import { redactExactText } from '../engine/pdfdoc/page-tools-redaction';
import { isSigned } from '../app/document/saveDocument';
import { PENDING_MARKS, SIGNED_REDACTION } from '../app/ai/redaction-tools';

interface BatchState {
  doc: PdfDocument;
  edited: boolean;
  /** what was redacted, looked for in the finished PDF (apply.ts) */
  redacted: Set<string>;
}
type Run = (
  input: Record<string, unknown>,
  state: BatchState,
  env: { password?: string; encodeJpeg?: JpegEncoder },
  out: { warnings: { code: string; message: string }[] },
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
  state.doc = await PdfDocument.open(bytes, env.password);
  state.edited = true;
}

/** Which pages the op turned into pictures, by their one-based numbers then, and what else went. */
function tell(out: Parameters<Run>[3], pages: number[], removed: Redacted['removed']): void {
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

export const REDACTION_EXECUTORS: Record<string, Run> = {
  async pdf_redact_text(input, state, env, out) {
    redactable(state.doc);
    const targets = (input.targets ?? [{ page: input.page, find: input.find }]) as {
      page?: number;
      find?: string;
    }[];
    if (targets.some((target) => target.page === undefined || target.find === undefined))
      refuse('give page and find, or targets');
    if (input.targets && (input.page !== undefined || input.find !== undefined))
      refuse('give page and find, or targets, not both');
    let bytes = state.doc.save();
    const pictures = new Set<number>();
    const removed = new Set<string | number>();
    for (const target of targets) {
      const page = pageIndex(target.page!, state.doc);
      const done = await redactExactText(bytes, page, target.find!, env.password, env.encodeJpeg);
      bytes = done.bytes;
      if (done.picture) pictures.add(page);
      for (const what of done.removed) removed.add(what);
    }
    tell(out, [...pictures], [...removed]);
    for (const target of targets) state.redacted.add(target.find!);
    state.doc.dispose();
    state.doc = await PdfDocument.open(bytes, env.password);
    state.edited = true;
    return `redacted ${plural(targets.length, 'phrase')}`;
  },
  async pdf_redact_area(input, state, env, out) {
    const { doc } = state;
    redactable(doc);
    if (listRedactions(doc).length) refuse(PENDING_MARKS);
    const areas = input.areas as { page: number; rect: Rect }[];
    for (const { page, rect } of areas) {
      if (rect.left >= rect.right || rect.bottom >= rect.top)
        refuse('The rectangle needs left < right and bottom < top.');
      if (!onVisiblePage(doc, pageIndex(page, doc), rect)) refuse(OFF_PAGE_AREA);
      markAreaRedaction(doc, pageIndex(page, doc), rect);
    }
    for (const text of redactedText(doc)) state.redacted.add(text);
    const applied = await applyRedactions(doc, env);
    if (!applied.pages.length) refuse('The areas could not be redacted.');
    tell(out, applied.pictures, applied.removed);
    await reopenScrubbed(state, env);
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
