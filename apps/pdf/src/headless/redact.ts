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
import { PdfDocument } from '../engine/pdfium/document';
import type { Rect } from '../engine/pdfium/links';
import { clearMetadata, SIGNED_METADATA } from '../engine/pdfium/metadata';
import {
  applyRedactions,
  listRedactions,
  markAreaRedaction,
  OFF_PAGE_AREA,
  onVisiblePage,
} from '../engine/pdfium/redact';
import { placesNote, type TextPlace } from '../engine/pdfium/text-places';
import { canModifyDocument, userPermissions } from '../engine/pdfium/security';
import { redactExactText } from '../engine/pdfdoc/page-tools-redaction';
import { isSigned } from '../app/document/saveDocument';
import { PENDING_MARKS, SIGNED_REDACTION } from '../app/ai/redaction-tools';

interface BatchState {
  doc: PdfDocument;
  edited: boolean;
}
interface BatchOut {
  warnings: { code: string; message: string }[];
  index: number;
}
type Run = (
  input: Record<string, unknown>,
  state: BatchState,
  env: { password?: string },
  out: BatchOut,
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

/** Warns where the redacted text still stands: the op does not remove it there. */
function warnElsewhere(places: TextPlace[], out: BatchOut): void {
  if (places.length)
    out.warnings.push({
      code: 'redacted_text_elsewhere',
      message: `op ${out.index}: ${placesNote(places)}`,
    });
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
    const places: TextPlace[] = [];
    for (const target of targets)
      bytes = await redactExactText(
        bytes,
        pageIndex(target.page!, state.doc),
        target.find!,
        env.password,
        (found) => places.push(...found),
      );
    warnElsewhere(places, out);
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
    if (!applyRedactions(doc, { onElsewhere: (places) => warnElsewhere(places, out) }))
      refuse('The areas could not be redacted.');
    await reopenScrubbed(state, env);
    return `redacted ${plural(areas.length, 'area')}`;
  },
  async pdf_redactions_apply(input, state, env, out) {
    const { doc } = state;
    redactable(doc);
    const count = listRedactions(doc).length;
    if (!count) refuse('There are no pending redaction marks.');
    applyRedactions(doc, {
      rasterizePages: input.rasterizePages === true,
      onElsewhere: (places) => warnElsewhere(places, out),
    });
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
