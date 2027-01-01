// SPDX-License-Identifier: Apache-2.0
// AVIF out with jSquash's AVIF encoder (Apache-2.0; libavif and libaom, BSD-2-Clause), its
// single-threaded build: the threaded one would start its own workers (the page is
// cross-origin isolated, so jSquash's `encode` would pick it). Runs in avif.worker.ts.
import { defaultOptions } from '@jsquash/avif/meta.js'
import factory, { type AVIFModule } from '@jsquash/avif/codec/enc/avif_enc.js'
import type { Pixels } from '../pixels'
import { isGraphic } from './graphic'

/** jSquash's `subsample`: 4:2:0 merges a graphic's thin lines of two colours into one */
const YUV420 = 1
const YUV444 = 3

let module: Promise<AVIFModule | undefined> | undefined

async function loadEncoder(wasmBinary?: Uint8Array): Promise<AVIFModule> {
  if (!wasmBinary) return factory({ noInitialRun: true })
  // compiled first: a failure inside instantiateWasm would leave the factory waiting for ever
  const compiled = await WebAssembly.compile(wasmBinary as BufferSource)
  return factory({
    noInitialRun: true,
    instantiateWasm: (imports, done) => {
      const instance = new WebAssembly.Instance(compiled, imports)
      done(instance, compiled)
      return instance.exports
    },
  })
}

/** AVIF bytes of `p` at `quality` (0–100); `wasmBinary` where it cannot be fetched (tests) */
export async function avifBytes(
  p: Pixels,
  quality = 80,
  wasmBinary?: Uint8Array,
): Promise<Uint8Array> {
  module ??= loadEncoder(wasmBinary).catch((error: unknown) => {
    module = undefined // a failed download is tried again at the next export
    throw error
  })
  const encoder = await module
  if (!encoder) throw new Error('the AVIF encoder did not load')
  const out = encoder.encode(
    new Uint8Array(p.data.buffer as ArrayBuffer, p.data.byteOffset, p.data.length),
    p.width,
    p.height,
    { ...defaultOptions, quality, subsample: isGraphic(p) ? YUV444 : YUV420 },
  )
  if (!out) throw new Error('AVIF encoding failed')
  return new Uint8Array(out)
}
