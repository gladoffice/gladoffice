// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveAssetRefs } from './assets'
import { docFromTemplate } from '../../artboard/src/utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../../artboard/src/export/gladoffice-file'
import type { ImageElement, Template } from '../../artboard/src/types'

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
