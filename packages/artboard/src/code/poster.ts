// SPDX-License-Identifier: Apache-2.0
/**
 * A code element's poster (docs/spec/code-layer.md, 5): its `posterTime` captured from its
 * running frame and written into the document's whole history without an undo step, only
 * where the element is still what it was captured from.
 */
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { canonicalJson } from '@gladoffice/platform/canonical-json'
import { fnv1a } from '../animation/random'
import { canvasHost } from '../components/canvas/host'
import type { ArtboardDocument, CodeElement } from '../types'
import { findElement } from '../utils/pages'
import { codeSeed } from './model'

/** the most pixels a side of a poster */
const MAX_SIDE = 2048

type Keyed = Pick<CodeElement, 'id' | 'runtime' | 'params' | 'posterTime' | 'width' | 'height'>

/**
 * what a poster is drawn from; `digest` is the script's (trust.svelte.ts codeDigest), and
 * the seed follows the id, so a pasted copy draws its own
 */
export const posterKey = (el: Keyed, digest: string): string =>
  [
    digest.slice(0, 16),
    el.runtime,
    fnv1a(canonicalJson(el.params ?? {})).toString(36),
    codeSeed(el).toString(36),
    el.posterTime ?? 0,
    `${Math.round(el.width)}x${Math.round(el.height)}`,
  ].join('.')

export const isPosterStale = (el: CodeElement, digest: string): boolean =>
  !el.poster || el.posterOf !== posterKey(el, digest)

/** a captured bitmap as an image data URL (tests inject one) */
export type EncodePoster = (bitmap: ImageBitmap) => Promise<string>

const toWebp: EncodePoster = async (bitmap) => {
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const [w, h] = [bitmap.width, bitmap.height].map((n) => Math.max(1, Math.round(n * k)))
  const canvas = new OffscreenCanvas(w!, h!)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w!, h!)
  // a browser that writes no WebP gives PNG
  return blobToDataUrl(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }))
}

/** captures under way, each with the document it started in */
const pending = new Map<string, ArtboardDocument>()

/**
 * Captures `el`'s poster moment with `capture` and stores it; a capture already under way
 * for the same key in the same document is not repeated, and one that ends after another document came in is
 * dropped.
 */
export async function drawPoster(
  el: CodeElement,
  digest: string,
  capture: (t: number) => Promise<ImageBitmap>,
  encode: EncodePoster = toWebp,
): Promise<void> {
  const key = posterKey(el, digest)
  const { id, src } = el
  const since = canvasHost.doc()
  const job = `${id}|${key}`
  // one started in another document is dropped when it ends, so it does not count
  const running = pending.get(job)
  if (running && canvasHost.inHistory(running)) return
  pending.set(job, since)
  try {
    const bitmap = await capture(el.posterTime ?? 0)
    let poster: string
    try {
      poster = await encode(bitmap)
    } finally {
      bitmap.close()
    }
    const target = (doc: ArtboardDocument) => {
      for (const page of [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)]) {
        const found = findElement(page, id)
        if (found?.type !== 'code') continue
        return found.src === src && posterKey(found, digest) === key ? found : undefined
      }
    }
    // an element changed meanwhile: nothing to write, and the document stays saved
    if (!target(canvasHost.doc())) return
    // every undo and redo state too: an undo never brings back a missing or stale poster
    canvasHost.amendHistory(since, (doc) => {
      const found = target(doc)
      if (found) [found.poster, found.posterOf] = [poster, key]
    })
  } finally {
    if (pending.get(job) === since) pending.delete(job)
  }
}
