// SPDX-License-Identifier: Apache-2.0
// setGlobal {bpm} scales the written tempos (docs/spec/music/format-ops.md, Song ops).
import { describe, expect, it } from 'vitest'
import { loadStretchRhythm, newScore, type MusicDoc } from '../src'
import { rejected, undoable } from './helpers'

/** a score at 100 BPM with a bar tempo, a ramp and a mid-bar tempo */
function tempos(): MusicDoc {
  return undoable(newScore(), [
    { op: 'setBar', section: 'a', bar: 2, tempo: 80 },
    { op: 'setBar', section: 'a', bar: 3, ramp: { bpm: 60, bars: 1 } },
    { op: 'setBar', section: 'a', bar: 4, tempoAt: [{ at: 96, bpm: 120 }] },
  ])
}
const written = (doc: MusicDoc) => {
  const bars = doc.sections[0]!.bars
  return [bars[1]!.tempo, bars[2]!.ramp?.bpm, bars[3]!.tempoAt?.[0]?.bpm]
}

describe('music ops setGlobal bpm and the written tempos', () => {
  it('music ops setGlobal bpm scales every written tempo by the same ratio', () => {
    const doc = undoable(tempos(), [{ op: 'setGlobal', bpm: 150 }])
    expect(doc.global.bpm).toBe(150)
    expect(written(doc)).toEqual([120, 90, 180])
    expect(doc.sections[0]!.bars[2]!.ramp!.bars).toBe(1)
    // the same tempo again changes nothing
    expect(written(undoable(doc, [{ op: 'setGlobal', bpm: 150 }]))).toEqual([120, 90, 180])
  })

  it('music ops setGlobal bpm rounds scaled tempos and clamps them to 20-300', () => {
    expect(written(undoable(tempos(), [{ op: 'setGlobal', bpm: 133 }]))).toEqual([106, 80, 160])
    expect(written(undoable(tempos(), [{ op: 'setGlobal', bpm: 300 }]))).toEqual([240, 180, 300])
    expect(written(undoable(tempos(), [{ op: 'setGlobal', bpm: 20 }]))).toEqual([20, 20, 24])
    // 75 × 114 / 100 is 85.5: rounded up, not lost to a floating-point ratio
    const doc = undoable(newScore(), [{ op: 'setBar', section: 'a', bar: 2, tempo: 75 }])
    expect(undoable(doc, [{ op: 'setGlobal', bpm: 114 }]).sections[0]!.bars[1]!.tempo).toBe(86)
  })

  it('music ops setGlobal bpm leaves the written tempos when the old tempo is not valid', () => {
    // an imported file may carry a song tempo of 0; correcting it keeps the written tempos
    const doc = tempos()
    doc.global.bpm = 0
    const fixed = undoable(doc, [{ op: 'setGlobal', bpm: 20 }])
    expect(fixed.global.bpm).toBe(20)
    expect(written(fixed)).toEqual([80, 60, 120])
  })

  // (here, as this file never loads the engine: docs/spec/music/editor.md, Transpose)
  it('music ops stretchRhythm before its engine loads is refused, to be sent again', async () => {
    expect(rejected(tempos(), [{ op: 'stretchRhythm', factor: 2 }]).error).toContain(
      'still loading; send it again',
    )
    await loadStretchRhythm()
    expect(undoable(tempos(), [{ op: 'stretchRhythm', factor: 2 }]).sections[0]!.bars).toHaveLength(
      8,
    )
  })

  it('music ops setGlobal with keepTempos leaves the written tempos', () => {
    const doc = undoable(tempos(), [{ op: 'setGlobal', bpm: 150, keepTempos: true }])
    expect(doc.global.bpm).toBe(150)
    expect(written(doc)).toEqual([80, 60, 120])
  })
})
