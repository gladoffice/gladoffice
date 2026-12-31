// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The time bar's thumbnails (docs/spec/video.md, 11, Timeline); jsdom decodes nothing, so the
// player is a stand-in that fails when told.
import { afterEach, expect, it, vi } from 'vitest'
import { cachedThumb, forgetThumbs, thumbAt } from './thumbs'

afterEach(() => vi.restoreAllMocks())

it('the thumbnails go with the timeline, and those still waiting are not decoded', async () => {
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const opened: HTMLMediaElement[] = []
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement) {
    opened.push(this)
  })
  const fail = async (n: number) => {
    await vi.waitFor(() => expect(opened).toHaveLength(n))
    opened.at(-1)!.dispatchEvent(new Event('error'))
  }
  const clip = 'blob:http://localhost/clip'
  const first = thumbAt(clip, 0)
  await fail(1)
  await first
  expect(cachedThumb(clip, 0)).toBeNull()

  const waiting = [thumbAt(clip, 1000), thumbAt(clip, 2000)]
  await vi.waitFor(() => expect(opened).toHaveLength(2))
  forgetThumbs()
  await fail(2)
  expect(await Promise.all(waiting)).toEqual([null, null])
  expect(opened).toHaveLength(2)
  for (const at of [0, 1000, 2000]) expect(cachedThumb(clip, at)).toBeUndefined()

  // the next timeline decodes them again
  const again = thumbAt(clip, 0)
  await fail(3)
  expect(await again).toBeNull()
  expect(cachedThumb(clip, 0)).toBeNull()
})
