// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A media file added by the user: a file that could not be read is not called unplayable
// (docs/spec/video.md, 11, Clips from outside).
import { expect, it, vi } from 'vitest'
import { clearToast, lastToast } from '../../dev/src/toasts'
import { importMedia } from './import-media'

const read = vi.hoisted(() => ({ result: null as unknown }))
vi.mock('../media/import', async (load) => ({
  ...(await load<typeof import('../media/import')>()),
  mediaFromFile: async () => {
    if (read.result instanceof Error) throw read.result
    return read.result
  },
}))

const clip = () => new File(['....'], 'clip.mp4', { type: 'video/mp4' })

it('a video that could not be read says Could not import, not that it cannot be played', async () => {
  clearToast()
  read.result = new Error('NotReadableError')
  expect(await importMedia(clip(), 1920)).toBeNull()
  expect(lastToast()?.text).toBe('Could not import clip.mp4')
})

it('a video the browser cannot play is refused as such', async () => {
  clearToast()
  read.result = null
  expect(await importMedia(clip(), 1920)).toBeNull()
  await vi.waitFor(() =>
    expect(lastToast()?.text).toBe('Could not add clip.mp4: this browser cannot play its video.'),
  )
})
