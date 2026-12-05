// SPDX-License-Identifier: Apache-2.0
// Placed and synthesized sounds (docs/spec/sound-effects.md, Placed and synthesized sounds).
import { describe, expect, it } from 'vitest'
import { renderSfx } from '@gladoffice/music-core/sfx'
import { peakFrame } from '@gladoffice/music-core/sfx-measure'
import { renderSynth, SYNTH_PARAM_NAMES, SYNTH_RECIPES } from '@gladoffice/music-core/sfx-synth'
import { AudioDoc } from '../src/model'
import { applyAudioOps, type AudioOpsApplied } from '../src/ops'
import { audioOpCatalogBody } from '../src/ops-catalog'
import { SYNTH_RECIPE_NAMES } from '../src/ops-sound'
import { soundGuide } from '../src/ops-sound-guide'
import { seedOf, variation } from '../src/sound-shape'
import { peak, sine } from './helpers'

const RATE = 48_000

/** a stereo document of one track: `seconds` of a quiet tone */
function stereo(seconds = 2) {
  const left = sine(220, seconds, RATE, 0.1)
  const doc = AudioDoc.fromChannels([left, left.slice()], RATE, 'Bed')
  return { doc, id: doc.tracks[0]!.id }
}

async function apply(doc: AudioDoc, ops: Record<string, unknown>[]): Promise<AudioOpsApplied> {
  const result = await applyAudioOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

const db = (x: number) => 20 * Math.log10(x)
/** the samples of the track over the clip the batch selected */
const placed = (doc: AudioDoc, r: AudioOpsApplied) =>
  doc.renderTrack(r.selection.track, r.selection.start, r.selection.end)

describe('placed and synthesized sounds', () => {
  it('the op schema lists the recipes and their parameters', () => {
    expect(SYNTH_RECIPE_NAMES).toEqual([...SYNTH_RECIPES])
    // the hosts pass the full parameters; the editor's own catalogue keeps a plain object
    const entry = audioOpCatalogBody([], [], soundGuide(undefined, [])).ops.find(
      (e) => e.op === 'insertSynth',
    )!
    expect(Object.keys(entry.schema!.properties!.params!.properties!).sort()).toEqual(
      [...SYNTH_PARAM_NAMES].sort(),
    )
    expect(entry.group).toBe('sound')
  })

  it('insertSynth overlays a recipe by default and nothing moves', async () => {
    const { doc, id } = stereo()
    const before = doc.tracks[0]!.clips
    const r = await apply(doc, [{ op: 'insertSynth', recipe: 'tick', at: 0.5 }])
    expect(doc.trackEnd(id)).toBe(2 * RATE)
    // the bed's clip is where it was, the tick on top of it
    expect(doc.tracks[0]!.clips[0]).toEqual(before[0])
    expect(doc.tracks[0]!.clips).toHaveLength(2)
    expect(r.selection.start).toBe(0.5 * RATE)
    expect(r.summary[0]).toMatch(/^overlaid tick sound \(0\.033 s\) at 0\.5 s of Bed/)
    // at -6 dBFS peak by default, summed with the bed
    const tick = renderSynth(
      'tick',
      {},
      RATE,
      seedOf({ op: 'insertSynth', recipe: 'tick', at: 0.5 }),
    )
    const out = placed(doc, r)
    const bed = sine(220, 2, RATE, 0.1).subarray(0.5 * RATE)
    for (const i of [0, 10, 100, 1000])
      expect(out[0]![i]).toBeCloseTo(bed[i]! + tick[i]! * 10 ** (-6 / 20), 6)
    // one undo step
    expect(doc.undo()).toBe(true)
    expect(doc.tracks[0]!.clips).toBe(before)
  })

  it('insertSound still inserts and what follows moves later', async () => {
    const { doc, id } = stereo()
    const click = renderSfx('click', RATE)
    const r = await apply(doc, [{ op: 'insertSound', sound: 'click', at: 1 }])
    expect(doc.trackEnd(id)).toBe(2 * RATE + click.length)
    expect(r.summary[0]).toMatch(/^inserted click/)
    // gainDb is relative to the built-in; overlay keeps the length
    const loud = stereo()
    const g = await apply(loud.doc, [
      { op: 'insertSound', sound: 'click', at: 1, gainDb: -6, mode: 'overlay' },
    ])
    expect(loud.doc.trackEnd(loud.id)).toBe(2 * RATE)
    const out = placed(loud.doc, g)[0]!
    const bed = sine(220, 2, RATE, 0.1).subarray(RATE)
    const k = peakFrame(click, RATE)
    expect(out[k]! - bed[k]!).toBeCloseTo(click[k]! * 10 ** (-6 / 20), 6)
  })

  it('align puts the onset, the peak or the end on at', async () => {
    const op = { op: 'insertSynth', recipe: 'noise', params: { attack: 0.2, decay: 0.05 }, seed: 3 }
    const sound = renderSynth('noise', op.params, RATE, 3)
    const p = peakFrame(sound, RATE)
    expect(p).toBeGreaterThan(0.15 * RATE)
    for (const [align, start] of [
      ['onset', RATE],
      ['peak', RATE - p],
      ['end', RATE - sound.length],
    ] as const) {
      const { doc } = stereo()
      const r = await apply(doc, [{ ...op, at: 1, align }])
      expect(r.selection.start, align).toBe(start)
      // the measured peak of what was placed is on 1 s, within one 10 ms window
      if (align === 'peak') {
        const clip = doc.tracks[0]!.clips[1]!
        const mono = clip.source[0]!.subarray(clip.offset, clip.offset + clip.length)
        expect(Math.abs(clip.at + peakFrame(mono, RATE) - RATE)).toBeLessThanOrEqual(0.01 * RATE)
        expect(r.summary[0]).toContain('its peak')
      }
    }
  })

  it('with a reverb send the peak as heard, the sound with its tail, lands on at', async () => {
    const { doc } = stereo()
    const op = {
      op: 'insertSynth',
      recipe: 'noise',
      // a falling breath whose dry peak lies 56 ms before the peak as heard (stage2-07 cut 4)
      params: {
        freq: 2600,
        toFreq: 867,
        glide: 0.26,
        q: 1.2,
        attack: 0.26,
        decay: 0.05,
        length: 0.42,
      },
      seed: 2,
      reverbSend: 0.3,
      at: 1,
      align: 'peak',
    }
    await apply(doc, [op])
    const clip = doc.tracks[0]!.clips[1]!
    const heard = new Float32Array(clip.length)
    for (const c of clip.source)
      for (let i = 0; i < clip.length; i++) heard[i]! += c[clip.offset + i]! / clip.source.length
    expect(Math.abs(clip.at + peakFrame(heard, RATE) - RATE)).toBeLessThanOrEqual(0.01 * RATE)
  })

  it('a start before 0 drops the head and says so', async () => {
    const { doc } = stereo()
    const sound = renderSynth('tone', { decay: 0.1 }, RATE, 0)
    const r = await apply(doc, [
      { op: 'insertSynth', recipe: 'tone', params: { decay: 0.1 }, at: 0.2, align: 'end', seed: 0 },
    ])
    expect(r.selection).toMatchObject({ start: 0, end: 0.2 * RATE })
    expect(r.summary[0]).toContain(
      `the first ${(sound.length - 0.2 * RATE) / RATE} s before 0 dropped`,
    )
    const out = placed(doc, r)[0]!
    const bed = sine(220, 2, RATE, 0.1)
    const head = sound.length - 0.2 * RATE
    expect(out[10]! - bed[10]!).toBeCloseTo(sound[head + 10]! * 10 ** (-6 / 20), 6)
  })

  it('pan keeps the near side and the centre', async () => {
    const silent = () => new AudioDoc(RATE, 2, [AudioDoc.newTrack('Fx', [])])
    const level = async (pan: number) => {
      const doc = silent()
      const r = await apply(doc, [
        { op: 'insertSynth', recipe: 'bell', at: 0, pan, gainDb: -6, seed: 1 },
      ])
      const [l, rr] = placed(doc, r)
      return [db(peak(l!)), db(peak(rr!))]
    }
    const [cl, cr] = await level(0)
    expect(cl).toBeCloseTo(-6, 4)
    expect(cr).toBeCloseTo(-6, 4)
    const [hl, hr] = await level(0.5)
    expect(hr).toBeCloseTo(-6, 4)
    expect(hl).toBeCloseTo(-6 + db(Math.SQRT2 * Math.cos((1.5 * Math.PI) / 4)), 4)
    const [fl, fr] = await level(-1)
    expect(fl).toBeCloseTo(-6, 4)
    expect(fr).toBe(-Infinity)
  })

  it('a mono document ignores pan and says so', async () => {
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack('Fx', [])])
    const r = await apply(doc, [{ op: 'insertSynth', recipe: 'tick', at: 0, pan: 0.7 }])
    expect(r.summary[0]).toContain('pan ignored: the document has 1 channel')
    expect(db(peak(placed(doc, r)[0]!))).toBeCloseTo(-6, 4)
  })

  it('vary stays within its bounds and repeats with its seed', async () => {
    for (let seed = 0; seed < 200; seed++) {
      const v = variation(1, seed)
      expect(Math.abs(v.db)).toBeLessThanOrEqual(2)
      expect(Math.abs(v.cents)).toBeLessThanOrEqual(40)
      expect(Math.abs(v.pan)).toBeLessThanOrEqual(0.15)
      expect(variation(0.5, seed).db).toBeCloseTo(v.db / 2, 12)
    }
    expect(variation(0, 5)).toEqual({ db: 0, cents: 0, pan: 0 })
    const once = async () => {
      const { doc } = stereo()
      const r = await apply(doc, [
        { op: 'insertSound', sound: 'pop', at: 0.5, vary: 1, seed: 42, mode: 'overlay' },
      ])
      return { r, out: placed(doc, r) }
    }
    const a = await once()
    const b = await once()
    expect(a.out).toEqual(b.out)
    const v = variation(1, 42)
    expect(a.r.summary[0]).toContain(`vary ${v.db >= 0 ? '+' : ''}${v.db.toFixed(2)} dB`)
    expect(a.r.summary[0]).toContain('(seed 42)')
    // a built-in is resampled by the pitch ratio
    const pop = renderSfx('pop', RATE)
    const ratio = 2 ** (v.cents / 1200)
    expect(
      Math.abs(a.r.selection.end - a.r.selection.start - pop.length / ratio),
    ).toBeLessThanOrEqual(1)
  })

  it('the default seed differs with at and repeats for the same op', () => {
    const op = { op: 'insertSynth', recipe: 'noise', at: 1 }
    expect(seedOf(op)).toBe(seedOf({ at: 1, recipe: 'noise', op: 'insertSynth' }))
    expect(seedOf(op)).not.toBe(seedOf({ ...op, at: 2 }))
    expect(seedOf({ ...op, seed: 9 })).toBe(9)
  })

  it('reverbSend adds a 1.5 s tail', async () => {
    const { doc } = stereo(4)
    const dry = renderSynth('pluck', {}, RATE, 0)
    const r = await apply(doc, [
      { op: 'insertSynth', recipe: 'pluck', at: 1, reverbSend: 0.5, seed: 0 },
    ])
    expect(r.selection.end - r.selection.start).toBe(dry.length + 1.5 * RATE)
    expect(r.summary[0]).toContain('reverb send 0.5 (+1.5 s tail)')
    const bed = sine(220, 4, RATE, 0.1)
    const out = placed(doc, r)
    // the tail sounds after the dry sound has ended, and differs between the channels
    const from = dry.length + 0.1 * RATE
    const tailL = out[0]!.map((x, i) => x - bed[RATE + i]!).subarray(from, from + 0.5 * RATE)
    const tailR = out[1]!.map((x, i) => x - bed[RATE + i]!).subarray(from, from + 0.5 * RATE)
    expect(peak(tailL)).toBeGreaterThan(0.001)
    expect(tailL).not.toEqual(tailR)
    // and fades to nothing at its end
    expect(Math.abs(out[0]![out[0]!.length - 1]! - bed[RATE + out[0]!.length - 1]!)).toBeLessThan(
      1e-6,
    )
  })

  it('a document without tracks gets a new track named after the recipe', async () => {
    const doc = new AudioDoc(RATE, 2, [])
    const r = await apply(doc, [{ op: 'insertSynth', recipe: 'impact', at: 0.25 }])
    expect(doc.tracks).toHaveLength(1)
    expect(doc.tracks[0]!.name).toBe('impact')
    expect(r.selection.start).toBe(0.25 * RATE)
    expect(r.summary[0]).toMatch(/^placed impact sound/)
  })

  it('a bad recipe or parameter is refused with the usage, and nothing changes', async () => {
    const { doc } = stereo()
    const typo = await applyAudioOps(doc, [{ op: 'insertSynth', recipe: 'bel' }])
    expect(typo).toMatchObject({ failure: { index: 0, op: 'insertSynth' } })
    if ('failure' in typo) expect(typo.failure.error).toContain('bell')
    const param = await applyAudioOps(doc, [
      { op: 'insertSynth', recipe: 'tick', params: { q: 3 } },
    ])
    expect('failure' in param).toBe(true)
    if ('failure' in param) {
      expect(param.failure.error).toContain('tick takes freq')
      expect(param.failure.usage).toContain('insertSynth')
    }
    expect(doc.canUndo).toBe(false)
  })

  it('250 sound ops on 3 tracks apply in a few seconds', async () => {
    const doc = new AudioDoc(RATE, 2, [
      AudioDoc.newTrack('A', [], 't1'),
      AudioDoc.newTrack('B', [], 't2'),
      AudioDoc.newTrack('C', [], 't3'),
    ])
    const ops = Array.from({ length: 250 }, (_, i) => {
      const recipe = SYNTH_RECIPES[i % SYNTH_RECIPES.length]!
      return {
        op: 'insertSynth',
        recipe,
        track: `t${(i % 3) + 1}`,
        at: (i * 12.5) / 250,
        pan: ((i % 7) - 3) / 3,
        vary: 0.3,
        ...(i % 10 === 0 ? { reverbSend: 0.3 } : {}),
      }
    })
    const t0 = performance.now()
    const r = await apply(doc, ops)
    const mix = doc.tracks.map((t) => doc.renderTrack(t.id, 0, 13 * RATE))
    const ms = performance.now() - t0
    console.log(`250 sound ops + rendering 3 tracks of 13 s at 48 kHz: ${Math.round(ms)} ms`)
    expect(r.summary).toHaveLength(250)
    expect(doc.tracks.map((t) => t.clips.length)).toEqual([84, 83, 83])
    expect(mix.every((ch) => ch.every((c) => c.every(Number.isFinite)))).toBe(true)
    // a generous bound for a loaded machine
    expect(ms).toBeLessThan(30_000)
  })
})
