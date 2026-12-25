// SPDX-License-Identifier: Apache-2.0
/** Faces for the PDF: fetched from our own origin once, parsed for their cmap and metrics. */
// Projects that compile this source get the runtime's module declaration too.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient shim, not a module
/// <reference path="./regenerator-runtime.d.ts" />
import { fetchLive } from '@gladoffice/platform/fetch-live'
import type { FaceLoader, LoadedFace } from './words'

/** Fetches and parses each face once (by URL); a face that fails to load is null. */
export function faceLoader(
  fetchBytes: (url: string) => Promise<Uint8Array | null> = fetchFace,
): FaceLoader {
  const cache = new Map<string, Promise<LoadedFace | null>>()
  return (source) => {
    let face = cache.get(source.url)
    if (!face) {
      face = parse(fetchBytes(source.url))
      cache.set(source.url, face)
    }
    return face
  }
}

/** A face file of our own origin, or null when it cannot be fetched. */
export async function fetchFace(url: string): Promise<Uint8Array | null> {
  const response = await fetchLive(new URL(url, document.baseURI))
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
}

async function parse(pending: Promise<Uint8Array | null>): Promise<LoadedFace | null> {
  try {
    const [fontkit, bytes] = await Promise.all([loadFontkit(), pending])
    if (!bytes) return null
    const font = fontkit.create(bytes)
    return {
      bytes,
      has: (codePoint) => font.hasGlyphForCodePoint(codePoint),
      baseline: font.ascent / (font.ascent - font.descent),
    }
  } catch {
    return null
  }
}

/** fontkit's module: its typings name `create`, its ES build exports one default object */
export async function loadFontkit(): Promise<typeof import('@pdf-lib/fontkit')> {
  // fontkit's Indic and Universal shapers (Devanagari, Bengali, Tamil, Khmer, …) run a
  // generator its published build transpiled for a global `regeneratorRuntime`, which the
  // runtime's module sets; nothing else does in Node, nor in a browser before OCR loads
  const [module] = await Promise.all([import('@pdf-lib/fontkit'), import('regenerator-runtime')])
  return (module as unknown as { default?: typeof module }).default ?? module
}
