// SPDX-License-Identifier: Apache-2.0
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk';
import { openDocumentWorker, restartDocumentWorker } from '@/app/render/pageMirror';
import { isPdfError } from '@/engine/errors';
import { SMALL } from './finishedSave';
import { operate, type OperationArgs, type OperationName } from './operations';

const MINUTE = 60_000;

/**
 * An operation of `operations.ts`: in the PDFium worker when the file is large, on the page when it
 * is small or the worker fails or gives no answer. N-up and the grid split can take minutes: they
 * have longer, and once a worker runs they are never done on the page, which they would freeze: a
 * dead worker makes way for a new one. `signal` ends those two at once.
 */
export async function runOperation<Name extends OperationName>(
  name: Name,
  bytes: Uint8Array,
  password: string | undefined,
  args: OperationArgs<Name>,
  assertCurrent: () => void,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const long = name === 'nup' || name === 'splitGrid';
  // what is inserted can be large where the document is not
  const small = bytes.length < SMALL && name !== 'insert' && name !== 'replace';
  const shared = small ? null : await openDocumentWorker(long);
  assertCurrent();
  if (shared) {
    const { worker } = shared;
    const copy = bytes.slice();
    let late = false;
    // a browser short of memory can end a worker without a word (finish-off-page.ts)
    const silent = setTimeout(
      () => {
        late = true;
        worker.dispose();
      },
      long ? 5 * MINUTE : MINUTE,
    );
    signal?.addEventListener('abort', restartDocumentWorker, { once: true });
    try {
      const after = await worker.call<Uint8Array>(
        { type: 'run', name, bytes: copy, password, args },
        [copy.buffer],
      );
      return sameBytes(bytes, after) ? bytes : after;
    } catch (error) {
      // before the check, which throws when the document changed; a worker started since is kept
      if (!worker.alive && (long || isStaleChunkError(error))) void openDocumentWorker(true);
      assertCurrent();
      // the page has no more memory for it than the worker
      if (isPdfError(error, 'OUT_OF_MEMORY') || (long && (late || worker.started))) throw error;
    } finally {
      clearTimeout(silent);
      signal?.removeEventListener('abort', restartDocumentWorker);
    }
  }
  return operate({ name, bytes, password, args: signal ? [...args, signal] : args });
}
