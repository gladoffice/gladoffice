// SPDX-License-Identifier: Apache-2.0
/**
 * A code element's poster (docs/spec/code-layer.md, 5): its `posterTime` captured from its
 * running frame and written into the document without an undo step, as a light field's
 * (lightfield/refresh.ts), only while the element is still what it was captured from.
 */
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { canonicalJson } from '@gladoffice/platform/canonical-json'
import { fnv1a } from '../animation/random'
import { canvasHost } from '../components/canvas/host'
import type { CodeElement } from '../types'
import { findElement } from '../utils/pages'

type Keyed = Pick<CodeElement, 'runtime' | 'params' | 'posterTime' | 'width' | 'height'>

/** what a poster is drawn from; `digest` is the script's (trust.svelte.ts codeDigest) */
export const posterKey = (el: Keyed, digest: string): string =>
  [
    digest.slice(0, 16),
    el.runtime,
    fnv1a(canonicalJson(el.params ?? {})).toString(36),
    el.posterTime ?? 0,
    `${Math.round(el.width)}x${Math.round(el.height)}`,
  ].join('.')

export const isPosterStale = (el: CodeElement, digest: string): boolean =>
  !el.poster || el.posterOf !== posterKey(el, digest)

/** a captured bitmap as an image data URL (tests inject one) */
export type EncodePoster = (bitmap: ImageBitmap) => Promise<string>

const toWebp: EncodePoster = async (bitmap) => {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  // a browser that writes no WebP gives PNG
  return blobToDataUrl(await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }))
}

const pending = new Set<string>()

/**
 * Captures `el`'s poster moment with `capture` and stores it; a capture already under way
 * for the same key is not repeated.
 */
export async function drawPoster(
  el: CodeElement,
  digest: string,
  capture: (t: number) => Promise<ImageBitmap>,
  encode: EncodePoster = toWebp,
): Promise<void> {
  const key = posterKey(el, digest)
  const { id, src } = el
  const job = `${id}|${key}`
  if (pending.has(job)) return
  pending.add(job)
  try {
    const bitmap = await capture(el.posterTime ?? 0)
    let poster: string
    try {
      poster = await encode(bitmap)
    } finally {
      bitmap.close()
    }
    canvasHost.mapDocument(
      (doc) => {
        for (const page of [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)]) {
          const target = findElement(page, id)
          if (target?.type !== 'code') continue
          if (target.src !== src || posterKey(target, digest) !== key) return
          target.poster = poster
          target.posterOf = key
          return
        }
      },
      { noHistory: true },
    )
  } finally {
    pending.delete(job)
  }
}
