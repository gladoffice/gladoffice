// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { addPicture, openPptx } from '../../src/glad'

it('a JPEG written as .jpg reuses the same picture stored as .jpeg, content types untouched', async () => {
  const opened = await openPptx(
    readFileSync(new URL('../fixtures/01_standard_business.pptx', import.meta.url)),
  )
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9])
  opened.archive.entries.set('ppt/media/image90.jpeg', Buffer.from(jpeg))
  const ct = '[Content_Types].xml'
  const types = opened.archive.readText(ct)!
  const withJpeg = types.includes('Extension="jpeg"')
    ? types
    : types.replace('</Types>', '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>')
  opened.archive.entries.set(ct, Buffer.from(withJpeg, 'utf8'))
  const pic = addPicture(opened, opened.deck.slides[0]!, {
    bytes: jpeg,
    ext: 'jpg',
    offset: { x: 914400, y: 914400, cx: 1828800, cy: 914400 },
  })!
  expect(pic.mediaRef).toBe('ppt/media/image90.jpeg')
  expect(opened.archive.readText(ct)).toBe(withJpeg)
})
