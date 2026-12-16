// SPDX-License-Identifier: Apache-2.0
// docs/spec/code-layer.md, 8, The video export: a code element's render gets each frame's own
// moment, not one rounded to before the frame's start.
import { describe, expect, it } from 'vitest'
import { artworkReader } from './run'

describe('artworkReader', () => {
  it('a code clip gets the exact moment of every frame', async () => {
    for (const fps of [25, 30, 30000 / 1001]) {
      const asked: number[] = []
      const reader = artworkReader(Infinity, false, async (ms) => {
        asked.push(ms)
        return null
      })
      const moments = [...Array(300).keys()].map((n) => n / fps)
      for (const t of moments) await reader.frame(t)
      expect(asked, String(fps)).toEqual(moments.map((t) => t * 1000))
    }
  })
})
