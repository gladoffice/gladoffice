// SPDX-License-Identifier: Apache-2.0
// Insert › Zoom (docs/spec/editors.md, Zoom): pictures of slides or sections that the
// show zooms into.
import { editor } from '../../store/editorStore.svelte'
import { t } from '../../i18n'
import { sectionRanges } from '../../sections/sections'
import type { ImageElement, ImageZoom, Page } from '../../types'
import { createImage, createText } from '../../utils/factory'
import { insertElements } from '../actions'

/** a zoom picture of `page`, a fifth of the slide wide */
async function zoomPicture(page: Page, zoom: ImageZoom): Promise<ImageElement> {
  const { width, height } = editor.doc
  const { rasterizePageToDataUrl } = await import('../../export/rasterize')
  const src = await rasterizePageToDataUrl(page, width, height, { scale: 0.5 })
  const w = Math.round(width / 5)
  return createImage({
    src,
    width: w,
    height: Math.round((w * height) / width),
    naturalAspect: width / height,
    link: { page: page.id },
    zoom,
  })
}

/** side by side, a little apart */
function row(pictures: ImageElement[], gap: number): ImageElement[] {
  let x = 0
  for (const p of pictures) {
    p.x = x
    x += p.width + gap
  }
  return pictures
}

/** Slide Zoom: a zoom to each of these slides, on the current slide */
export async function insertSlideZooms(pageIds: string[]): Promise<void> {
  const pages = editor.doc.pages.filter((p) => pageIds.includes(p.id))
  const pictures = await Promise.all(pages.map((p) => zoomPicture(p, { kind: 'slide' })))
  if (pictures.length) insertElements(row(pictures, 24))
}

/** Section Zoom: a zoom to each of these sections (their first slide), coming back */
export async function insertSectionZooms(sectionIds: string[]): Promise<void> {
  const pictures = await Promise.all(
    sectionRanges(editor.doc)
      .filter((r) => sectionIds.includes(r.section.id) && r.pages.length)
      .map((r) =>
        zoomPicture(editor.doc.pages[r.pages[0]!]!, {
          kind: 'section',
          section: r.section.id,
          return: true,
        }),
      ),
  )
  if (pictures.length) insertElements(row(pictures, 24))
}

/**
 * Summary Zoom: a new slide before the first section, in a section of its own, with a
 * title and a zoom to every section.
 */
export async function insertSummaryZoom(): Promise<void> {
  const ranges = sectionRanges(editor.doc).filter((r) => r.pages.length)
  if (!ranges.length) return
  const pictures = await Promise.all(
    ranges.map((r) =>
      zoomPicture(editor.doc.pages[r.pages[0]!]!, {
        kind: 'section',
        section: r.section.id,
        return: true,
      }),
    ),
  )
  const { width, height } = editor.doc
  editor.addPage((ranges[0]!.pages[0] ?? 0) - 1)
  editor.addSection(t('Summary Section'))
  const title = createText({
    text: t('Summary'),
    fontSize: Math.round(height / 14),
    fontWeight: 700,
    x: Math.round(width / 12),
    y: Math.round(height / 12),
    width: Math.round((width * 10) / 12),
  })
  // three to a row under the title
  const gap = Math.round(width / 40)
  pictures.forEach((p, i) => {
    p.x = Math.round(width / 12) + (i % 3) * (p.width + gap)
    p.y = Math.round(height / 3) + Math.floor(i / 3) * (p.height + gap)
  })
  editor.addElements([title, ...pictures])
}
