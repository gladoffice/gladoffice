// SPDX-License-Identifier: Apache-2.0
/** The part of node:zlib the engine uses, for a browser as well */
import { Buffer } from 'buffer'
import { Inflate } from 'fflate'

export { zlibSync as deflateSync } from 'fflate'

/** little enough that a part packed to swell passes the limit by a few megabytes at most */
const STEP = 4096

export function inflateRawSync(data: Uint8Array, options: { maxOutputLength: number }): Buffer {
  const chunks: Uint8Array[] = []
  let size = 0
  const inflate = new Inflate((chunk) => {
    size += chunk.length
    if (size > options.maxOutputLength) throw new RangeError('The part is over the size limit')
    chunks.push(chunk)
  })
  for (let at = 0; at < data.length; at += STEP)
    inflate.push(data.subarray(at, at + STEP), at + STEP >= data.length)
  return Buffer.concat(chunks)
}
