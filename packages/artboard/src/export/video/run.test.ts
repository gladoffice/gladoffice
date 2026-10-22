// SPDX-License-Identifier: Apache-2.0
// The video export's clip reader (run.ts): a clip it cannot decode lets its input go.
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ disposed: 0, track: null as unknown }))

vi.mock('./media', () => {
  class Input {
    async getPrimaryVideoTrack() {
      return state.track
    }
    dispose() {
      state.disposed++
    }
  }
  class BlobSource {}
  return { Input, BlobSource, CanvasSink: class {}, MP4: {}, QTFF: {}, WEBM: {}, MATROSKA: {} }
})

import { clipReader } from './run'

describe('the clip reader', () => {
  it('a clip without a video track is let go', async () => {
    state.disposed = 0
    state.track = null
    expect(await clipReader(new Blob(['x']), false)).toBeNull()
    expect(state.disposed).toBe(1)
  })

  it('a clip the browser cannot decode is let go', async () => {
    state.disposed = 0
    state.track = { canDecode: async () => false }
    expect(await clipReader(new Blob(['x']), false)).toBeNull()
    expect(state.disposed).toBe(1)
  })
})
