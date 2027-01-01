// SPDX-License-Identifier: Apache-2.0
import { region } from '@gladoffice/platform/region';
import type { BatesOptions } from '@/engine/pdfium/bates';
import type { DecorationEdit } from '@/engine/pdfium/decorate';
import type {
  BackgroundSpec,
  HeaderFooterSpec,
  PageNumberSpec,
  WatermarkSpec,
} from '@/engine/pdfium/decorations';
import type { PdfDocument } from '@/engine/pdfium/document';
import { canModifyDocument } from '@/engine/pdfium/security';
import { getCjkRegion } from '@/engine/text/config';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { onPages } from './edits';
import { DocumentOpCancelled, runBytesOp, type DocumentOpGuard } from './runDocumentOp';
import { runOperation } from './workerOperation';

export interface DecorationActionGuard extends DocumentOpGuard {
  document?: PdfDocument;
  signal?: AbortSignal;
  canApply?: () => boolean;
}

function captureDecorationAction(guard: DecorationActionGuard): () => void {
  let owner = guard.document;
  return () => {
    owner ??= documentStore.getState().doc ?? undefined;
    if (
      !owner ||
      owner.isDisposed ||
      documentStore.getState().doc !== owner ||
      guard.signal?.aborted ||
      guard.canApply?.() === false
    )
      throw new DocumentOpCancelled();
    if (!canModifyDocument(owner)) throw new DocumentOpCancelled();
    guard.assertCurrent?.();
  };
}

/** `bytes` with `edit` done, in the PDFium worker; the same bytes when there is nothing to remove. */
export function decorated(
  bytes: Uint8Array,
  password: string | undefined,
  edit: DecorationEdit,
  assertCurrent: () => void,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const page = { fonts: document.baseURI, cjk: getCjkRegion(), region: region() };
  return runOperation('decorate', bytes, password, [edit, page], assertCurrent, signal);
}

/** As one step, ended by the overlay's Cancel or the guard's signal. */
function run(label: string, edit: DecorationEdit, asked: DecorationActionGuard = {}) {
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, ...(asked.signal ? [asked.signal] : [])]);
  const guard = { ...asked, signal };
  return runBytesOp(
    label,
    async (before, assertCurrent, password) => {
      uiStore.getState().setBusyCancel(() => stop.abort());
      const after = await decorated(before, password, edit, assertCurrent, signal);
      if (after === before) throw new DocumentOpCancelled();
      return after;
    },
    { ...guard, assertCurrent: captureDecorationAction(guard) },
  );
}

export const decorationActions = {
  watermark: (spec: WatermarkSpec, guard?: DecorationActionGuard) =>
    run(`watermark: ${onPages(spec.pages)}`, { kind: 'watermark', spec }, guard),
  headerFooter: (spec: HeaderFooterSpec, guard?: DecorationActionGuard) =>
    run(`header and footer: ${onPages(spec.pages)}`, { kind: 'headerFooter', spec }, guard),
  pageNumbers: (spec: PageNumberSpec, guard?: DecorationActionGuard) =>
    run(`page numbers: ${onPages(spec.pages)}`, { kind: 'pageNumbers', spec }, guard),
  bates: (spec: BatesOptions, guard?: DecorationActionGuard) =>
    run(`Bates numbers: ${onPages(spec.pages)}`, { kind: 'bates', spec }, guard),
  background: (spec: BackgroundSpec, guard?: DecorationActionGuard) =>
    run(`background: ${onPages(spec.pages)}`, { kind: 'background', spec }, guard),
  remove: (groupId: string, guard?: DecorationActionGuard) =>
    run('removeDecoration', { kind: 'remove', groupId }, guard),
};
