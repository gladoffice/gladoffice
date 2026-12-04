// SPDX-License-Identifier: Apache-2.0
// The Transpose dialog's Note values ops and selection (docs/spec/music/editor.md, Transpose).
import { describe, expect, it } from 'vitest'
import type { MusicDoc } from '@gladoffice/music-core'
import { stretchOps, stretchedSelection } from '../src/note-values.svelte'

describe('music note values', () => {
  it('music note values stretch the later spans of a section first, each span once', () => {
    const spans = [
      { section: 'a', bar: 2, toBar: 3 },
      { section: 'b', bar: 1, toBar: 1 },
      { section: 'a', bar: 6, toBar: 7 },
      { section: 'a', bar: 2, toBar: 3 },
    ]
    expect(stretchOps(spans, 0.5)).toEqual([
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 6, toBar: 7 },
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 2, toBar: 3 },
      { op: 'stretchRhythm', factor: 0.5, section: 'b', bar: 1, toBar: 1 },
    ])
    expect(stretchOps([], 2)).toEqual([{ op: 'stretchRhythm', factor: 2 }])
  })

  it('music note values keep the selection on the stretched bars', () => {
    const doc = (a: number, b: number) =>
      ({
        sections: [
          { id: 'a', bars: Array(a).fill({}) },
          { id: 'b', bars: Array(b).fill({}) },
        ],
      }) as unknown as MusicDoc
    const span = { section: 'a', bar: 2, toBar: 3 }
    // bars 2-3 of 4 halved: one bar, so 3 bars in all
    expect(stretchedSelection({ from: 1, to: 2 }, [span], doc(4, 2), doc(3, 2))).toEqual({
      anchor: 1,
      focus: 1,
    })
    // bars 2-3 doubled: four bars; another section's bars are not counted, nor a span twice
    expect(stretchedSelection({ from: 1, to: 2 }, [span, span], doc(4, 2), doc(6, 9))).toEqual({
      anchor: 1,
      focus: 4,
    })
  })
})
