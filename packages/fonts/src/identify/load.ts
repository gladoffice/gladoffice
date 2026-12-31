// SPDX-License-Identifier: Apache-2.0
// The descriptors' file, on the font site beside the fonts (docs/spec/fonts.md, Identify a font).
import { fetchLive } from '@gladoffice/platform/fetch-live'
import { fontFileUrl } from '../urls'
import { decodeShapes, type FaceShapes } from './shapes'

/** `hosted/font-shapes/<name>.bin`, named by the start of its SHA-256; written by tools/font-shapes/make.ts */
export const SHAPES_FILE = 'f1f568e5537ea64a.bin'

let loading: Promise<FaceShapes[]> | undefined

async function load(): Promise<FaceShapes[]> {
  const res = await fetchLive(fontFileUrl('font-shapes', SHAPES_FILE))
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
