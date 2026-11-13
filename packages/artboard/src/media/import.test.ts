// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A video or audio file as a media element (docs/spec/editors.md, Video and audio).
import { afterEach, expect, it, vi } from 'vitest'
import { mediaFromFile } from './import'

afterEach(() => vi.restoreAllMocks())

it('a video file that cannot be decoded is not a video', async () => {
  // the browser fails to read it: the element reports an error once given its source
  const proto = HTMLMediaElement.prototype
  vi.spyOn(proto, 'load').mockImplementation(() => {})
  const src = Object.getOwnPropertyDescriptor(proto, 'src')!
  vi.spyOn(proto, 'src', 'set').mockImplementation(function (this: HTMLMediaElement, v: string) {
    src.set!.call(this, v)
    if (v) queueMicrotask(() => this.onerror?.(new Event('error')))
  })
  const file = new File(['not a video at all'], 'fake.mp4', { type: 'video/mp4' })
  expect(await mediaFromFile(file, 1920)).toBeNull()
})
