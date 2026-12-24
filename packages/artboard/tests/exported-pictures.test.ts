// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-rpc.md, document_export `options`: a design's page pictures at the given scale
import { beforeEach, expect, it, vi } from 'vitest'

const rasterizePage = vi.fn(async (..._args: unknown[]) => new Blob(['png']))
vi.mock('../src/export/rasterize', () => ({ rasterizePage, pictureFonts: () => ({}) }))
vi.mock('../src/export/images', () => ({ zipPictures: async () => new Blob(['zip']) }))
vi.mock('../src/fly-through/shot', () => ({ pageShot: () => undefined }))

const { exportedPictures } = await import('../src/export/dialog-exports')

const doc = { name: 'Deck', width: 100, height: 50, pages: [{ id: 'a' }, { id: 'b' }] } as never
const scales = () => rasterizePage.mock.calls.map((call) => (call[3] as { scale?: number }).scale)

beforeEach(() => rasterizePage.mockClear())

it('a ZIP of every page leaves the hidden ones out; the page on screen goes out', async () => {
  const deck = { ...(doc as object), pages: [{ id: 'a' }, { id: 'b', hidden: true }] } as never
  const drawn = () => rasterizePage.mock.calls.map((call) => (call[0] as { id: string }).id)
  await exportedPictures(deck, 'Deck', 'zip', undefined, 0, undefined)
  expect(drawn()).toEqual(['a'])
  await exportedPictures(deck, 'Deck', 'png', undefined, 1, undefined)
  expect(drawn()).toEqual(['a', 'b'])
})

it("a design's PNG takes the given scale, one page or a ZIP", async () => {
  expect(await exportedPictures(doc, 'Deck', 'png', { scale: 3 }, 1, undefined)).toMatchObject({
    file: 'Deck.png',
  })
  await exportedPictures(doc, 'Deck', 'zip', { scale: 1 }, 0, undefined)
  await exportedPictures(doc, 'Deck', 'jpeg', { scale: 3, quality: 50 }, 0, [1])
  // the dialog's default, 2×, when none is given or the value is not one it offers
  await exportedPictures(doc, 'Deck', 'png', { scale: 5 }, 0, undefined)
  expect(scales()).toEqual([3, 1, 1, 3, 2])
  expect(rasterizePage.mock.calls[3]?.[3]).toMatchObject({ format: 'jpeg', quality: 0.5 })
})
