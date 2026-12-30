// SPDX-License-Identifier: Apache-2.0
import type { Bar, MusicDoc } from './model'
import { playedBpm } from './preset-compat'

/**
 * The score as slow practice plays it (docs/spec/music/editor.md, Practice speed): every
 * tempo times `speed`. The notes are synthesised again, not stretched, so their pitch stays.
 */
export function atSpeed(doc: MusicDoc, speed: number): MusicDoc {
  // a written tempo past the limits plays clamped: that one is slowed
  const slow = (bpm: number) => playedBpm(bpm) * speed
  const bar = (b: Bar): Bar => ({
    ...b,
    ...(b.tempo !== undefined ? { tempo: slow(b.tempo) } : {}),
    ...(b.ramp ? { ramp: { ...b.ramp, bpm: slow(b.ramp.bpm) } } : {}),
    ...(b.tempoAt ? { tempoAt: b.tempoAt.map((t) => ({ ...t, bpm: slow(t.bpm) })) } : {}),
  })
  return {
    ...doc,
    global: { ...doc.global, bpm: slow(doc.global.bpm) },
    sections: doc.sections.map((s) => ({ ...s, bars: s.bars.map(bar) })),
  }
}
