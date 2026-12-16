// SPDX-License-Identifier: Apache-2.0
// docs/spec/code-layer.md, 8, The video export: a code element's render gets each frame's own
// moment, so a script that counts frames from t draws every frame once.
import { describe, expect, it } from 'vitest'
import { artworkReader } from './run'

describe('artworkReader', () => {
  it('a code clip gets the exact moment of every frame', async () => {
    const asked: number[] = []
    const reader = artworkReader(Infinity, false, async (ms) => {
      asked.push(ms)
      return null
    })
    const fps = 30
    for (let n = 0; n < 90; n++) await reader.frame(n / fps)
    expect(asked.map((ms) => Math.floor((ms / 1000) * fps))).toEqual([...Array(90).keys()])
  })
})
