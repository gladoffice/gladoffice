// SPDX-License-Identifier: Apache-2.0
/** The page's end of the workers that finish saves (docs/spec/editors/pdf.md, PDFium off the page thread). */
import { WorkerTimeoutError, createTimedWorker } from '@gladoffice/platform/timed-worker';
import type { RawSave } from './finish-save';

// not a static import: this chunk would then bring the whole clean-up with it
const finishHere = async (raw: RawSave) => (await import('./finish-save')).finishEdit(raw);

const finisher = () =>
  createTimedWorker<RawSave, Uint8Array>({
    create: () =>
      typeof Worker === 'undefined'
        ? null
        : new Worker(new URL('./finish-save.worker.ts', import.meta.url), { type: 'module' }),
    inline: finishHere,
  });
// two, as a worker does one job at a time and a Save never waits behind a recovery copy
const saves = finisher();
const recoveries = finisher();

/** What PDFium wrote moves to the worker; the opened file is the editor's, so it is copied. */
const written = (raw: RawSave): ArrayBuffer[] => [
  raw.bytes.buffer as ArrayBuffer,
  ...(raw.readable ? [raw.readable.buffer as ArrayBuffer] : []),
  ...(raw.sources ?? []).flatMap((from) => written(from.raw)),
];

/**
 * A browser short of memory can end a worker without a word. Half of what the shell waits for a
 * save, so the page still finishes it in time; the longest measured took 4 s.
 */
const LIMIT_MS = 60_000;
/** One did: nobody waits that long twice, so the page finishes the rest of the session's saves. */
let silent = false;

/** `raw` is used up, whether or not this succeeds. Aborting `recovery` stops a recovery copy. */
export async function finishOffPage(raw: RawSave, recovery?: AbortSignal): Promise<Uint8Array> {
  if (silent) return finishHere(raw);
  const call = { transfer: written(raw), timeoutMs: LIMIT_MS, loadMs: 0 };
  const work = recovery ? recoveries.run(raw, { ...call, signal: recovery }) : saves.run(raw, call);
  work.catch((error) => (silent ||= error instanceof WorkerTimeoutError));
  return work;
}
