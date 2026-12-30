// SPDX-License-Identifier: Apache-2.0
import { finishSave, type RawSave } from '@/engine/pdfdoc/finish-save';

/** Below this a save is finished, and an operation done, before a worker has started. */
export const SMALL = 1 << 19;

/**
 * The save that `take` starts, finished off the page. `take` reads the document at once, before
 * any await; it is asked again when the worker fails, as the bytes went with it, and the page then
 * finishes that save itself: what was deleted never stays in a file for want of a worker.
 */
export async function finishedSave(
  take: () => RawSave | Uint8Array,
  recovery?: AbortSignal,
): Promise<Uint8Array> {
  const raw = take();
  if (raw instanceof Uint8Array) return raw;
  if (raw.bytes.length < SMALL) return finishSave(raw);
  try {
    const { finishOffPage } = await import('@/engine/pdfdoc/finish-off-page');
    return await finishOffPage(raw, recovery);
  } catch {
    recovery?.throwIfAborted();
    const again = take();
    return again instanceof Uint8Array ? again : finishSave(again);
  }
}
