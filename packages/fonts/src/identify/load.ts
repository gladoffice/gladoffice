// SPDX-License-Identifier: Apache-2.0
// The descriptors' file, written by tools/font-shapes/make.ts (docs/spec/fonts.md, Identify a font).
import { fetchLive } from '@gladoffice/platform/fetch-live'
import { decodeShapes, type FaceShapes } from './shapes'

let loading: Promise<FaceShapes[]> | undefined

async function load(): Promise<FaceShapes[]> {
  const res = await fetchLive(new URL('./font-shapes.bin', import.meta.url))
  if (!res.ok || !res.body) throw new Error(`font shapes: HTTP ${res.status}`)
  const plain = res.body.pipeThrough(new DecompressionStream('gzip'))
  return decodeShapes(new Uint8Array(await new Response(plain).arrayBuffer()))
}

/** every described face; a failed load is tried again on the next use */
export function loadShapes(): Promise<FaceShapes[]> {
  loading ??= load().catch((error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}
