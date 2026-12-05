// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { ZipLimitError, type CentralRecord } from './central-directory'

type Payload = Pick<CentralRecord, 'name' | 'method' | 'csize' | 'usize'>

/** The same positional input bound and output reservation for sync and async inflaters. */
export class ZipPayloadReader {
  size = 0

  private readonly entry: Payload

  constructor(entry: Payload) {
    this.entry = entry
    if (entry.method !== 0 && entry.method !== 8)
      throw new Error(`zip: unsupported compression method ${entry.method} for ${entry.name}`)
    if (entry.method === 0 && entry.csize > entry.usize) this.tooLarge()
  }

  *chunks<T>(read: (at: number, length: number) => T, start: number): Generator<T> {
    for (let at = 0; at < this.entry.csize; at += 4096)
      yield read(start + at, Math.min(4096, this.entry.csize - at))
  }

  accept(chunk: Uint8Array): void {
    this.size += chunk.length
    if (this.size > this.entry.usize) this.tooLarge()
  }

  private tooLarge(): never {
    const { name, usize } = this.entry
    throw new ZipLimitError(`part ${name} inflates past the ${usize} bytes it declares`, {
      entry: name,
      limit: usize,
    })
  }
}
