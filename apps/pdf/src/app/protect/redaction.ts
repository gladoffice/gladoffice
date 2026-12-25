// SPDX-License-Identifier: Apache-2.0
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { PdfAgentFailure } from '@/app/ai/agent-failure';
import type { OperationArgs } from '@/app/document/operations';
import {
  DocumentOpCancelled,
  readDocument,
  runBytesOp,
  type DocumentOpGuard,
} from '@/app/document/runDocumentOp';
import { runOperation } from '@/app/document/workerOperation';
import { uiStore } from '@/app/stores/uiStore';
import type { RedactedTexts } from '@/engine/pdfdoc/page-tools-redaction';
import { findTextPlaces, type Redacted } from '@/engine/pdfium/text-places';

/**
 * A redaction of `operations.ts` as one step, ended by the overlay's Cancel, and where its text
 * still stands; null when not done. `refused` words the engine's error.
 */
export async function runRedaction<Name extends 'redact' | 'redactTexts'>(
  label: string,
  name: Name,
  args: OperationArgs<Name>,
  guard: DocumentOpGuard,
  refused = (error: unknown) => error,
): Promise<Redacted | null> {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  const assertCurrent = () => {
    guard.assertCurrent?.();
    if (stop.signal.aborted) throw new DocumentOpCancelled();
  };
  let done!: RedactedTexts;
  guard.signal?.addEventListener('abort', cancel, { once: true });
  try {
    const ok = await runBytesOp(
      label,
      async (bytes, current, password) => {
        uiStore.getState().setBusyCancel(cancel);
        done = await runOperation(name, bytes, password, args, current, stop.signal).catch(
          (error: unknown) => {
            throw refused(error);
          },
        );
        return sameBytes(bytes, done.bytes) ? bytes : done.bytes;
      },
      { ...guard, assertCurrent },
    );
    if (!ok && guard.run && stop.signal.aborted)
      throw new PdfAgentFailure(
        'forbidden',
        'The user cancelled this redaction: do not repeat it.',
      );
    if (!ok) return null;
  } finally {
    guard.signal?.removeEventListener('abort', cancel);
  }
  const places = await readDocument('redactApply', (doc) => findTextPlaces(doc, done.terms));
  const pictures = done.pictures.map((page) => page + 1);
  return places && { places, pictures, removed: done.removed };
}
