// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The encoder probe in Linux WebKit browsers (docs/spec/editors.md, Video and animated GIF
// export › Encoding): WebKitGTK and WPE answer no to every codec until their media stack
// has started, which asking a media element what it plays does.
import { afterEach, expect, it, vi } from 'vitest'
import { browserEncoders } from './encoder'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('the encoder probe wakes the media stack first', async () => {
  let awake = false
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation(() => {
    awake = true
    return 'maybe'
  })
  vi.stubGlobal(
    'VideoEncoder',
    class {
      static isConfigSupported = async (config: VideoEncoderConfig) => ({
        supported: awake,
        config,
      })
    },
  )
  const env = await browserEncoders(1280, 720, 30)
  expect(await env.canEncode('avc')).toBe(true)
})
