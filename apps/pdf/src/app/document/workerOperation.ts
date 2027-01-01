// SPDX-License-Identifier: Apache-2.0
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk';
import { openDocumentWorker, restartDocumentWorker } from '@/app/render/pageMirror';
import { isPdfError } from '@/engine/errors';
import { SMALL } from './finishedSave';
import {
  LONG,
  operate,
  type OperationArgs,
  type OperationName,
  type OperationResult,
} from './operations';

const MINUTE = 60_000;
/** Those whose work the size of the document does not tell. */
const ANY_SIZE: readonly OperationName[] = [
  'insert',
  'replace',
  'redact',
  'redactTexts',
  'clean',
  'readTexts',
  'writeTexts',
  'decorate',
];

/**
 * An operation of `operations.ts`: in the PDFium worker when the file is large, on the page when it
 * is small or the worker fails or gives no answer. Those that can take minutes (`LONG`) have
 * longer, counted again from each page that is reported. Once a worker runs they are never
 * done on the page, which they would freeze: a dead worker makes way for a new one. Only a redaction
 * whose code the worker could not load is, as it changed nothing yet. `signal` ends those at once.
 */
export async function runOperation<Name extends OperationName>(
  name: Name,
  bytes: Uint8Array,
  password: string | undefined,
  args: OperationArgs<Name>,
  assertCurrent: () => void,
  signal?: AbortSignal,
  onPage = (): Promise<OperationResult<Name>> =>
    operate({ name, bytes, password, args: signal ? [...args, signal] : args }),
): Promise<OperationResult<Name>> {
  const long = LONG.includes(name);
  const small = bytes.length < SMALL && !ANY_SIZE.includes(name);
  const shared = small ? null : await openDocumentWorker(long);
  assertCurrent();
  if (shared) {
    const { worker } = shared;
    let late = false;
    // a browser short of memory can end a worker without a word (finish-off-page.ts)
    const giveUp = () => {
      late = true;
      worker.dispose();
    };
    let silent: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      clearTimeout(silent);
      silent = setTimeout(giveUp, long ? 5 * MINUTE : MINUTE);
    };
    wait();
    worker.onProgress = wait;
    signal?.addEventListener('abort', restartDocumentWorker, { once: true });
    try {
      const copy = bytes.slice();
      const after = await worker.call<OperationResult<Name>>(
        { type: 'run', name, bytes: copy, password, args },
        [copy.buffer],
      );
      return after instanceof Uint8Array && sameBytes(bytes, after)
        ? (bytes as OperationResult<Name>)
        : after;
    } catch (error) {
      // before the check, which throws when the document changed; a worker started since is kept
      if (!worker.alive && (long || isStaleChunkError(error))) void openDocumentWorker(true);
      assertCurrent();
      // the page has no more memory for it than the worker, but for a small change it needs less
      const full = isPdfError(error, 'OUT_OF_MEMORY') && name !== 'edit';
      const unloaded = name.startsWith('redact') && isStaleChunkError(error);
      if (full || (long && !unloaded && (late || worker.started))) throw error;
    } finally {
      worker.onProgress = null;
      clearTimeout(silent);
      signal?.removeEventListener('abort', restartDocumentWorker);
    }
  }
  return onPage();
}
