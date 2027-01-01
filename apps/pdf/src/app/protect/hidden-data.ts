// SPDX-License-Identifier: Apache-2.0
/** Remove hidden data (docs/spec/editors/pdf.md): what a clean copy leaves out, and the copy. */
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { DocumentOpCancelled, readDocument, runBytesOp } from '@/app/document/runDocumentOp';
import { isSigned } from '@/app/document/saveDocument';
import { runOperation } from '@/app/document/workerOperation';
import { UserFacingError } from '@/app/error-message';
import { t } from '@/app/i18n.svelte';
import { uiStore } from '@/app/stores/uiStore';
import { isPdfError } from '@/engine/errors';
import type { CleanCopy } from '@/engine/pdfdoc/clean-copy';
import { listRedactions } from '@/engine/pdfium/redact';

export interface Inspected extends CleanCopy {
  source: Uint8Array;
}

/** Null only when the overlay's Cancel ended it: whatever else keeps it from being read says so. */
export async function inspectHiddenData(): Promise<Inspected | null> {
  const stop = new AbortController();
  const assertCurrent = () => {
    if (stop.signal.aborted) throw new DocumentOpCancelled();
  };
  try {
    const inspected = await readDocument('hiddenData', async (doc, source) => {
      if (isSigned(doc)) throw new UserFacingError(t('dialogs.hiddenData.signed'));
      if (listRedactions(doc).length) throw new UserFacingError(t('dialogs.hiddenData.redactions'));
      uiStore.getState().setBusyCancel(() => stop.abort());
      return {
        ...(await runOperation('clean', source, undefined, [], assertCurrent, stop.signal)),
        source,
      };
    });
    if (!inspected && !stop.signal.aborted)
      throw new UserFacingError(t('dialogs.hiddenData.changed'));
    return inspected;
  } catch (error) {
    if (error instanceof DocumentOpCancelled) return null;
    if (isPdfError(error, 'UNSUPPORTED') || isPdfError(error, 'SAVE'))
      throw new UserFacingError(t('dialogs.hiddenData.refused'));
    throw error;
  }
}

/** Puts the copy in the place of the document it was made from, as one step. */
export const removeHiddenData = ({ bytes, source }: Inspected): Promise<boolean> =>
  runBytesOp('hidden data: all removed', async (before) => {
    if (!sameBytes(before, source)) throw new UserFacingError(t('dialogs.hiddenData.changed'));
    return bytes;
  });
