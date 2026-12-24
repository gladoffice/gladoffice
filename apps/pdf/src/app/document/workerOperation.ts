// SPDX-License-Identifier: Apache-2.0
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { openDocumentWorker, restartDocumentWorker } from '@/app/render/pageMirror';
import { PdfError } from '@/engine/errors';
import { SMALL } from './finishedSave';
import { operate, type OperationArgs, type OperationName } from './operations';

const MINUTE = 60_000;

/**
 * An operation of `operations.ts`: in the PDFium worker when the file is large, on the page when it
 * is small or the worker fails or gives no answer. N-up and the grid split can take minutes: they
 * have longer, and one that got as far as an error or the limit is not begun again on the page,
 * which it would freeze. `signal` ends those two at once.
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
  const shared = bytes.length < SMALL && name !== 'insert' ? null : await openDocumentWorker();
  assertCurrent();
  if (shared) {
    const { worker } = shared;
    const copy = bytes.slice();
    let late = false;
    // a browser short of memory can end a worker without a word (finish-off-page.ts)
    const silent = setTimeout(
      () => {
        late = true;
        if (long) restartDocumentWorker();
        else worker.dispose();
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
      assertCurrent();
      if (long && late) throw new PdfError('OUT_OF_MEMORY', `No answer to ${name} in time`);
      if (long && worker.alive) throw error;
    } finally {
      clearTimeout(silent);
      signal?.removeEventListener('abort', restartDocumentWorker);
    }
  }
  return operate({ name, bytes, password, args: signal ? [...args, signal] : args });
}
