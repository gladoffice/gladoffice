// SPDX-License-Identifier: Apache-2.0
// Reading from a drive that may be slow or never answer (docs/spec/shell.md, A file changed on
// disk).
import type { BrowserFileHandle } from './types'

/** a network drive or a cloud folder may never answer */
const DISK_WAIT_MS = 3000
/** what the desktop app is asked for at once: little enough for a slow drive in that time */
const RANGE_BYTES = 1 << 20

/** the refusal of a drive that is silent, not of a file it cannot give */
export class NoAnswer extends Error {}

/** What was asked of a drive; refused when that takes too long or `signal` gives it up. */
export async function answered<T>(asked: Promise<T>, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer('The drive gave no answer.')), DISK_WAIT_MS)
  })
  const answer = await Promise.race([asked, late]).finally(() => clearTimeout(timer))
  signal?.throwIfAborted()
  return answer
}

/** A file's bytes, however long they take while each part is `answered`; refused past `max`. */
export async function answeredBytes(
  handle: Pick<BrowserFileHandle, 'getFile' | 'ranges'>,
  signal?: AbortSignal,
  max = Infinity,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; file?: File }> {
  // the desktop app's `getFile` reads the whole file first
  const parts = handle.ranges && (await answered(handle.ranges(), signal))
  const file = handle.ranges ? undefined : await answered(handle.getFile(), signal)
  const size = (parts ?? file)?.size ?? Infinity
  if (size > max || size === Infinity) throw new Error('The file is gone or too large.')
  const bytes = new Uint8Array(size)
  const reader = file?.stream().getReader()
  let at = 0
  try {
    for (;;) {
      const part = parts
        ? at < size && (await answered(parts.read(at, Math.min(at + RANGE_BYTES, size)), signal))
        : (await answered(reader!.read(), signal)).value
      if (!part || !part.length) break
      bytes.set(part, at)
      at += part.length
    }
  } catch (error) {
    void reader?.cancel().catch(() => {})
    throw error
  }
  const now = handle.ranges ? (await answered(handle.ranges(), signal))?.size : at
  if (at !== size || now !== size) throw new Error('The file changed while it was read.')
  return { bytes, ...(file ? { file } : {}) }
}
