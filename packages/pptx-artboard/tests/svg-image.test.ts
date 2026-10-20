// SPDX-License-Identifier: Apache-2.0
// An ornament piece is an image whose src is an SVG data URL (stylepick's engine,
// docs/spec/stylepick.md 5.8.6): it goes out as the PNG the host draws, as generated icons do.
import { createDocument, createImage, createPage } from '@gladoffice/artboard/model'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx, importPptx, loadDataUrl } from '../src/index'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="80" height="80"><path d="M4 36V4H36" fill="none" stroke="#aa3322"/></svg>'
const SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

function deck() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Ornament' })
  const page = createPage()
  page.elements = [
    {
      ...createImage({ src: SRC, x: 40, y: 40, width: 80, height: 80 }),
      deco: 'ornament',
      ornamentKind: 'corner',
    },
  ]
  doc.pages = [page]
  return doc
}

describe('SVG data-URL pictures', () => {
  it('are left to the host, which gives a PNG that is written as the picture', async () => {
    expect(await loadDataUrl(SRC)).toBeNull()
    const asked: string[] = []
    const { bytes, notice } = await exportPptx(deck(), {
      loadImage: async (src) => {
        asked.push(src)
        return { bytes: PNG, ext: 'png' }
      },
    })
    expect(asked).toEqual([SRC])
    expect(notice).toEqual([])
    const media = Object.keys(unzipSync(bytes)).filter((p) => p.startsWith('ppt/media/'))
    expect(media.some((p) => p.endsWith('.png'))).toBe(true)
    const back = (await importPptx(bytes)).doc
    expect(back.pages[0]!.elements.filter((e) => e.type === 'image')).toHaveLength(1)
  })

  it('without a host picture are reported, not dropped silently', async () => {
    const { notice } = await exportPptx(deck(), { loadImage: async () => null })
    expect(notice.map((n) => n.kind)).toEqual(['image-source'])
  })

  // spec 5.8.13 asked for the SVG itself beside the PNG (asvg:svgBlip); the writer has no
  // svgBlip path yet, generated icons go out as PNG only (reported to the artboard side)
  it.todo('also carries the SVG itself as asvg:svgBlip')
})
