// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Pictures site → img2: a style picture's file name from its row.
import { expect, it } from 'vitest'
import { stylePictureFile, stylePicturesByStyle } from '../src/picker/pictures.mjs'

it("a style picture's file name says its picture site", () => {
  expect(stylePictureFile({ id: 'ukiyo-e--still' })).toBe('ukiyo-e--still.webp')
  expect(stylePictureFile({ id: 'neo-brutal--scene', site: 2 })).toBe('img2-neo-brutal--scene.webp')
  expect(stylePictureFile({ id: 'neo-brutal--scene', site: 12 })).toBe(
    'img12-neo-brutal--scene.webp',
  )
})

it("lists each style's pictures by theme, each on its picture site", () => {
  const rows = [
    { id: 'a--person', style: 'a', theme: 'person', status: 'accepted', site: 2 },
    { id: 'a--scene', style: 'a', theme: 'scene', status: 'accepted' },
    { id: 'a--still', style: 'a', theme: 'still', status: 'accepted' },
    { id: 'b--scene', style: 'b', theme: 'scene', status: 'accepted', site: 2 },
    { id: 'b--still', style: 'b', theme: 'still', status: 'accepted', site: 2 },
    { id: 'c--still', style: 'c', theme: 'still', status: 'needs-human' },
    { id: 'c--night', style: 'c', theme: 'night', status: 'accepted' },
  ]
  expect(Object.fromEntries(stylePicturesByStyle(rows))).toEqual({
    a: [
      { theme: 'still', name: 'a--still.webp' },
      { theme: 'scene', name: 'a--scene.webp' },
      { theme: 'person', name: 'img2-a--person.webp' },
    ],
    b: [
      { theme: 'still', name: 'img2-b--still.webp' },
      { theme: 'scene', name: 'img2-b--scene.webp' },
    ],
  })
})
