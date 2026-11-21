// SPDX-License-Identifier: Apache-2.0
// Cut tails at a section's start (docs/spec/music/format-ops.md, set_section_mix cutTails).
import { describe, expect, it } from 'vitest'
import {
  MusicRenderer,
  applyMusicOps,
  defaultMix,
  defaultParams,
  newScore,
  parseMusicFile,
  renderScore,
  serializeText,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { CUT_FADE_SECONDS } from '../src/synth/cuts'
import { sampleBytes } from './helpers'

const SR = 16_000
/** 120 BPM in 4/4: section a is bars 1-2 (0-4 s), the gap bar 4-6 s, section b 6-8 s */
const GAP = 4 * SR
const AFTER = 6 * SR
const FADE = Math.round(CUT_FADE_SECONDS * SR)

const whole = (pitch: number, chord?: number[]): NoteEvent => ({
  pitch,
  dur: { base: 1 },
  vel: 0.8,
  ...(chord ? { chord } : {}),
})

/** A pad with a three-second release and a ringing piano into a rest bar, then section b. */
function gapPiece(): MusicDoc {
  const doc = newScore('Gap')
  doc.global.bpm = 120
  doc.tracks = (['pad', 'keys'] as const).map((id) => {
    const preset = id === 'pad' ? 'pad' : 'epiano'
    return {
      id,
      name: id,
      kind: 'notes' as const,
      instrument: {
        preset,
        params: { ...defaultParams(preset), ...(id === 'pad' ? { release: 3 } : {}) },
      },
      mix: defaultMix({ reverbSend: 0.6 }),
    }
  })
  doc.sections = [
    {
      id: 'a',
      name: 'A',
      bars: [
        { notes: { pad: [whole(60, [64, 67])], keys: [whole(72)] } },
        { notes: { pad: [whole(62, [65, 69])], keys: [whole(74)] } },
      ],
    },
    { id: 'gap', name: 'Gap', bars: [{ notes: {} }] },
    { id: 'b', name: 'B', bars: [{ notes: { keys: [whole(76)] } }] },
  ]
  doc.form = ['a', 'gap', 'b']
  return doc
}

const ok = (doc: MusicDoc, ops: unknown[]) => {
  const r = applyMusicOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r.doc
}
const peak = (a: Float32Array, from: number, to: number) => {
  let top = 0
  for (let i = from; i < to; i++) top = Math.max(top, Math.abs(a[i] ?? 0))
  return top
}
const maxDiff = (a: Float32Array, b: Float32Array, from = 0, to = Math.max(a.length, b.length)) => {
  let top = 0
  for (let i = from; i < to; i++) top = Math.max(top, Math.abs((a[i] ?? 0) - (b[i] ?? 0)))
  return top
}

describe('music cut tails', () => {
  it('set_section_mix cutTails sets and clears the cut for one track or the whole section', () => {
    const doc = gapPiece()
    const one = ok(doc, [{ op: 'set_section_mix', section: 'gap', track: 'pad', cutTails: true }])
    expect(one.sections[1]!.mix).toEqual({ pad: { cutTails: true } })
    const all = ok(one, [{ op: 'set_section_mix', section: 'gap', cutTails: true }])
    expect(all.sections[1]!.cutTails).toBe(true)
    const cleared = ok(all, [{ op: 'set_section_mix', section: 'gap', cutTails: false }])
    expect(cleared.sections[1]!.cutTails).toBeUndefined()
    expect(cleared.sections[1]!.mix).toBeUndefined()
    const r = applyMusicOps(doc, [{ op: 'set_section_mix', section: 'gap', mute: true }])
    expect('failure' in r && r.failure.error).toMatch(/need a track/)
  })

  it('a gap section with cutTails after a ringing pad renders at digital silence after the fade', () => {
    const doc = ok(gapPiece(), [{ op: 'set_section_mix', section: 'gap', cutTails: true }])
    const out = renderScore(doc, { sampleRate: SR })
    // sound before the 5 ms fade, none from the section's start to section b, sound after
    expect(peak(out.left, GAP - SR / 50, GAP - FADE)).toBeGreaterThan(1e-3)
    expect(peak(out.left, GAP, AFTER)).toBe(0)
    expect(peak(out.right, GAP, AFTER)).toBe(0)
    expect(peak(out.left, AFTER, AFTER + SR / 2)).toBeGreaterThan(1e-3)
  })

  it("without cutTails the pad's release and the reverb tail ring into the gap", () => {
    const out = renderScore(gapPiece(), { sampleRate: SR })
    expect(peak(out.left, GAP + SR, AFTER)).toBeGreaterThan(1e-3)
  })

  it("cutTails on one track cuts only that track's notes", () => {
    const dry = (doc: MusicDoc) => {
      doc.master.reverb.wet = 0
      doc.master.compression = 0
      return doc
    }
    const cut = dry(
      ok(gapPiece(), [{ op: 'set_section_mix', section: 'gap', track: 'pad', cutTails: true }]),
    )
    const noPad = dry(ok(gapPiece(), [{ op: 'set_track_mix', track: 'pad', mute: true }]))
    const a = renderScore(cut, { sampleRate: SR })
    const b = renderScore(noPad, { sampleRate: SR })
    // after the fade only the piano rings, as with the pad muted
    expect(peak(a.left, GAP, AFTER)).toBeGreaterThan(1e-4)
    expect(maxDiff(a.left, b.left, GAP, AFTER)).toBeLessThan(1e-6)
  })

  it("the reverb takes the section's own sound after a cut", () => {
    const quiet = (doc: MusicDoc) => {
      doc.master.compression = 0
      // the cut section plays a note at its start
      doc.sections[1]!.bars[0]!.notes = { keys: [whole(79)] }
      return doc
    }
    const cut = quiet(ok(gapPiece(), [{ op: 'set_section_mix', section: 'gap', cutTails: true }]))
    const alone = quiet(gapPiece())
    alone.sections[0]!.bars = alone.sections[0]!.bars.map(() => ({ notes: {} }))
    const a = renderScore(cut, { sampleRate: SR })
    const b = renderScore(alone, { sampleRate: SR })
    expect(peak(a.left, GAP, AFTER)).toBeGreaterThan(1e-3)
    expect(maxDiff(a.left, b.left, GAP, AFTER)).toBeLessThan(1e-6)
    expect(maxDiff(a.right, b.right, GAP, AFTER)).toBeLessThan(1e-6)
  })

  it("the editor's renderer and its progressive render match renderScore with cut tails", () => {
    const doc = ok(gapPiece(), [{ op: 'set_section_mix', section: 'gap', cutTails: true }])
    const reference = renderScore(doc, { sampleRate: SR })
    const renderer = new MusicRenderer(SR)
    const full = renderer.update(doc)
    expect(maxDiff(full.left, reference.left)).toBeLessThan(1e-4)
    expect(peak(full.left, GAP, AFTER)).toBe(0)
    // progressive: chunks that end inside the fade equal update to the bit
    const pass = new MusicRenderer(SR).progressive(doc)
    const left = new Float32Array(pass.length)
    const sizes = [GAP - FADE + 7, FADE / 2, 3_001]
    for (let k = 0, chunk = pass.next(sizes[0]!); chunk; chunk = pass.next(sizes[++k % 3]!))
      left.set(chunk.left, chunk.from)
    expect(maxDiff(left, full.left)).toBe(0)
    // a patch after the cut matches a fresh render
    const edited = ok(doc, [
      { op: 'set_note', section: 'b', bar: 1, note: 1, track: 'keys', pitch: 'C6' },
    ])
    const patched = renderer.update(edited)
    expect(patched.stats.full).toBe(false)
    expect(maxDiff(patched.left, new MusicRenderer(SR).update(edited).left)).toBeLessThan(1e-4)
    // turning the cut off rebuilds: the tail is back
    const uncut = renderer.update(gapPiece())
    expect(peak(uncut.left, GAP + SR, AFTER)).toBeGreaterThan(1e-3)
  }, 60_000)

  it('a file with cutTails round-trips and an older file reads unchanged', () => {
    const doc = ok(gapPiece(), [
      { op: 'set_section_mix', section: 'gap', cutTails: true },
      { op: 'set_section_mix', section: 'b', track: 'keys', cutTails: true },
    ])
    const text = serializeText(doc)
    expect(text).toContain('"schema": 4')
    const back = parseMusicFile(text)
    expect(back.sections[1]!.cutTails).toBe(true)
    expect(back.sections[2]!.mix).toEqual({ keys: { cutTails: true } })
    expect(serializeText(back)).toBe(text)
    // a schema 3 file cannot say it
    expect(() => parseMusicFile(text.replace('"schema": 4', '"schema": 3'))).toThrow(/cutTails|mix/)
    const sample = parseMusicFile(sampleBytes())
    expect(serializeText(parseMusicFile(serializeText(sample)))).toBe(serializeText(sample))
    expect(serializeText(sample)).not.toContain('cutTails')
  })
})
