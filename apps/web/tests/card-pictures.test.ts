// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, it, onTestFinished } from 'vitest'
import type { Template } from '@gladoffice/artboard/model'
import { writeCardPictures } from '../config/card-pictures'

// its cache keeps the files it read open, and Windows deletes no open file
sharp.cache(false)

it('writes each card picture at twice the size its card draws it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-card-pictures-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const picture = { width: 1200, height: 800, channels: 3, background: '#a52' } as const
  for (const name of ['sea.webp', 'later.webp'])
    await sharp({ create: { ...picture, noise: { type: 'gaussian', mean: 128, sigma: 30 } } })
      .webp()
      .toFile(join(dir, name))
  const image = (name: string, width: number, cropScale = 1) => ({
    ...{ type: 'image', src: `asset:${name}`, naturalAspect: 1.5 },
    ...{ width, height: width / 1.5, cropScale, cropX: 0, cropY: 0 },
  })
  // a 1600 × 1000 website's card is 168 px high and 268.8 px wide: 0.168 of its size
  const template = {
    ...{ category: 'website', width: 1600, height: 1000 },
    pages: [
      {
        elements: [
          image('sea.webp', 500),
          { type: 'group', children: [image('sea.webp', 600, 2)] },
        ],
      },
      { elements: [image('later.webp', 600)] },
    ],
  } as unknown as Template
  const out = join(dir, 'out')
  expect(await writeCardPictures([template], dir, out)).toBe(1)
  expect(readdirSync(out)).toEqual(['sea.webp'])
  // 600 px zoomed twice, at 0.168, for a screen of two device pixels a CSS pixel
  expect(await sharp(join(out, 'sea.webp')).metadata()).toMatchObject({ width: 404, height: 269 })
})
