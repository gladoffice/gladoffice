// SPDX-License-Identifier: Apache-2.0
/** The page's end of the workers that finish saves (docs/spec/editors/pdf.md, PDFium off the page thread). */
import { createTimedWorker } from '@gladoffice/platform/timed-worker';
import { finishEdit, type RawSave } from './finish-save';

const finisher = () =>
  createTimedWorker<RawSave, Uint8Array>({
    create: () =>
      typeof Worker === 'undefined'
        ? null
        : new Worker(new URL('./finish-save.worker.ts', import.meta.url), { type: 'module' }),
    inline: finishEdit,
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

/** `raw` is used up, whether or not this succeeds. Aborting `recovery` stops a recovery copy. */
export function finishOffPage(raw: RawSave, recovery?: AbortSignal): Promise<Uint8Array> {
  const call = { transfer: written(raw), timeoutMs: LIMIT_MS };
  return recovery ? recoveries.run(raw, { ...call, signal: recovery }) : saves.run(raw, call);
}
