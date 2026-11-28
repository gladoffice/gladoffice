// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures of slides on their boards (docs/spec/fly-through.md, 3.3 and 11.4), with
 * transparent backgrounds, cached per page and drawing options. An edited slide is a new page.
 */
import type { ArtboardDocument, Page } from '../types'
import { pageHeight } from '../utils/pages'
import { revealPage } from './reveal'

/** output px per page px: the nearest billboard ahead takes about a third of the frame */
const SCALE = 0.4

const pictures = new WeakMap<Page, Map<string, Promise<string | null>>>()

/** the picture of the slide `id` of `doc` (a PNG data URL), or null */
export function slideFace(
  doc: ArtboardDocument,
  id: string | undefined,
  { scale = SCALE, reveal = 1 }: { scale?: number; reveal?: number } = {},
): Promise<string | null> {
  const at = doc.pages.findIndex((p) => p.id === id)
  const page = doc.pages[at]
  if (!page) return Promise.resolve(null)
  const height = pageHeight(doc, page)
  const number = at + 1
  const key = `${scale}|${reveal}|${doc.width}|${height}|${number}`
  let variants = pictures.get(page)
  if (!variants) pictures.set(page, (variants = new Map()))
  let picture = variants.get(key)
  if (!picture) {
    picture = import('../export/rasterize')
      .then((m) =>
        m.rasterizePageToDataUrl(
          { ...revealPage(page, reveal), background: 'transparent', backgroundImage: undefined },
          doc.width,
          height,
          { scale, number },
        ),
      )
      .catch(() => null)
    variants.set(key, picture)
  }
  return picture
}
