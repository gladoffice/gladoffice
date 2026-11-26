// SPDX-License-Identifier: Apache-2.0
/**
 * The pictures of the slides a road shows ahead in the canvas's edit mode
 * (docs/spec/slides-stage.md, 3.3, Billboards): each slide drawn as the show lays it on the
 * road (its own fill and background picture left out), at a billboard's size, once per page
 * object (an edited slide is a new object, so it is drawn again). Loaded with `import()` by
 * the shot's `faces` only when a road deck is edited.
 */
import type { ArtboardDocument, Page } from '../../types'
import { pageHeight } from '../../utils/pages'

/** output px per page px: the nearest billboard ahead takes about a third of the frame */
const SCALE = 0.4

const pictures = new WeakMap<Page, Promise<string | null>>()

/** the picture of the slide `id` of `doc` (a PNG data URL), or null */
export function slideFace(doc: ArtboardDocument, id: string | undefined): Promise<string | null> {
  const at = doc.pages.findIndex((p) => p.id === id)
  const page = doc.pages[at]
  if (!page) return Promise.resolve(null)
  let picture = pictures.get(page)
  if (!picture) {
    picture = import('../../export/rasterize')
      .then((m) =>
        m.rasterizePageToDataUrl(
          { ...page, background: 'transparent', backgroundImage: undefined },
          doc.width,
          pageHeight(doc, page),
          { scale: SCALE, number: at + 1 },
        ),
      )
      .catch(() => null)
    pictures.set(page, picture)
  }
  return picture
}
