// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { availableFormats } from '../src/formats'

afterEach(() => vi.unstubAllGlobals())

/** a browser whose Opus encoder takes plain settings and, unless `opusMember`, no `opus` member */
function stubEncoder(opusMember: boolean) {
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => ({
      supported: config.codec === 'opus' && (opusMember || !('opus' in config)),
    }),
  })
}

it('Save As offers Ogg Opus only when the Opus encoder takes its settings', async () => {
  stubEncoder(false)
  expect((await availableFormats(48000, 2)).map((f) => f.id)).not.toContain('ogg')
  stubEncoder(true)
  expect((await availableFormats(48000, 2)).map((f) => f.id)).toContain('ogg')
})
