// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveAssetRefs } from './assets'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { parseGladOfficeFile, serializeDoc } from '@gladoffice/artboard/export/gladoffice-file'
import type { ImageElement, Template } from '@gladoffice/artboard/types'

const cases = [
  [
    'banner-local1000-vaporwave-streamer-twitch-g20995',
    'local1000-20995-controller-embroidery',
    686,
    420,
    1187,
    663,
  ],
  ['calendar-griya-market-may-g3032', 'b2-3032-batik-parcel', 97, 305, 253, 326],
  ['youtube-madhubani-glazed-fish-g5131', 'batch6-shard1-fish', 516, 27, 764, 600],
] as const

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))

describe('accepted near-ground cut-outs', () => {
  it.each(cases)(
    'opening an accepted near-ground template keeps its cut-out and placement through save and reopen: %s',
    (id, original, x, y, width, height) => {
      const template = read(`../templates/${id}.json`) as Template
      const src = `data:image/webp;base64,${readFileSync(
        new URL(`../assets/img/${original}-cut.webp`, import.meta.url),
      ).toString('base64')}`
      const resolved = resolveAssetRefs(template, (name) =>
        name === `${original}-cut.webp` ? src : `/templates/img/${name}`,
      )
      const reopened = parseGladOfficeFile(serializeDoc(docFromTemplate(resolved)))
      const picture = reopened.pages[0]!.elements.find(
        (el): el is ImageElement => el.type === 'image' && el.src === src,
      )
      expect(picture).toMatchObject({
        x,
        y,
        width,
        height,
        radius: 0,
        cropX: 0.5,
        cropY: 0.5,
        cropScale: 1,
      })
      expect(picture?.mask).toBeUndefined()
      const manifest = read('../assets/manifest.json').assets
      expect(manifest[`${original}-cut.webp`]).toMatchObject({
        method: 'cutout',
        derivedFrom: `${original}.webp`,
      })
      // A full-size cut-out keeps the original's pixel density before WebP encoding.
      expect(manifest[`${original}-cut.webp`].cutoutBox.width).toBeGreaterThan(width / 2)
    },
  )
})

/** The bulk run's placements the owner accepted (2026-10-27): template, page (from 1),
 * element id, cut-out and the element's box. */
const bulk = read('./near-ground-bulk-accepted.json') as [
  string,
  number,
  string,
  string,
  number,
  number,
  number,
  number,
][]

/** the image elements showing `src` anywhere in `node` (pages nest elements in groups and
 * frames, and opening a template gives elements new ids) */
const findImages = (node: unknown, src: string, out: ImageElement[] = []): ImageElement[] => {
  if (!node || typeof node !== 'object') return out
  const el = node as { src?: unknown; type?: unknown }
  if (el.type === 'image' && el.src === src) out.push(node as ImageElement)
  for (const value of Object.values(node)) findImages(value, src, out)
  return out
}

describe('accepted near-ground cut-outs of the bulk run', () => {
  const byTemplate = new Map<string, typeof bulk>()
  for (const row of bulk) byTemplate.set(row[0], [...(byTemplate.get(row[0]) ?? []), row])

  // The retired video templates' placements were dropped (2026-11-16); 439 on 433 pages of
  // 394 templates before.
  it('lists the 403 accepted placements on 397 pages of 360 templates', () => {
    expect(bulk).toHaveLength(403)
    expect(new Set(bulk.map(([id, page]) => `${id}#${page}`)).size).toBe(397)
    expect(byTemplate.size).toBe(360)
  })

  it('opening an accepted near-ground template keeps its cut-out and placement through save and reopen: bulk run', () => {
    const manifest = read('../assets/manifest.json').assets
    for (const [id, rows] of byTemplate) {
      const template = read(`../templates/${id}.json`) as Template
      const resolved = resolveAssetRefs(template, (name) => `/templates/img/${name}`)
      const reopened = parseGladOfficeFile(serializeDoc(docFromTemplate(resolved)))
      for (const [, page, elementId, cut, x, y, width, height] of rows) {
        const src = `/templates/img/${cut}`
        const picture = findImages(reopened.pages[page - 1], src).find(
          (el) => el.x === x && el.y === y,
        )
        expect(picture, `${id} p${page} ${elementId}`).toMatchObject({
          src,
          x,
          y,
          width,
          height,
          radius: 0,
          cropX: 0.5,
          cropY: 0.5,
          cropScale: 1,
        })
        expect(picture?.mask).toBeUndefined()
        expect(manifest[cut], cut).toMatchObject({ method: 'cutout' })
        // img0 is full: every new cut-out lives on picture site 1
        expect(cut.startsWith('img1-'), cut).toBe(true)
      }
    }
  })
})
