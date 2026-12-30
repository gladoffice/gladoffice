// SPDX-License-Identifier: Apache-2.0
// Every audio_apply op through the op layer: times in seconds become frames, the effect
// lands on the asked range only, and each batch is one undo step (docs/spec/audio.md, AI).
import { describe, expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { applyAudioOps, type AudioOpEnv, type AudioOpsApplied } from '../src/ops'
import { audioOpCatalogBody } from '../src/ops-catalog'
import { frequency, noise, peak, ramp, rms, sine, tone } from './helpers'

const RATE = 8000
const S = (seconds: number) => Math.round(seconds * RATE)

/** a 4-second stereo ramp: each sample says where it came from */
function rampDoc() {
  const left = ramp(S(4))
  const d = AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
  return { doc: d, id: d.tracks[0]!.id, left }
}

function sineDoc(freq = 440, seconds = 4, amp = 0.5) {
  const left = sine(freq, seconds, RATE, amp)
  const d = AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
  return { doc: d, id: d.tracks[0]!.id, left }
}

async function ok(doc: AudioDoc, ops: unknown[], env?: AudioOpEnv): Promise<AudioOpsApplied> {
  const result = await applyAudioOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

const all = (doc: AudioDoc, id: string) => doc.renderTrack(id, 0, doc.trackEnd(id))[0]!

/** one undo brings back the length and samples before the batch */
function undoesTo(doc: AudioDoc, id: string, before: Float32Array) {
  expect(doc.undo()).toBe(true)
  expect([...all(doc, id)]).toEqual([...before])
}

describe('audio ops through the op layer', () => {
  it('select sets the selection in frames and changes nothing', async () => {
    const { doc, id } = rampDoc()
    const done = await ok(doc, [{ op: 'select', from: 1, to: 2.5 }])
    expect(done.selection).toEqual({ track: id, start: S(1), end: S(2.5) })
    expect(done.changed).toBe(false)
    expect(doc.canUndo).toBe(false)
    // without a range: the cursor at the selection's start on that track
    const cursor = await ok(doc, [{ op: 'select' }], {
      selection: { track: id, start: S(3), end: S(3) },
    })
    expect(cursor.selection).toEqual({ track: id, start: S(3), end: S(3) })
  })

  it('copy puts the range on the clipboard and leaves the sound', async () => {
    const { doc, id, left } = rampDoc()
    const done = await ok(doc, [{ op: 'copy', from: 1, to: 2 }])
    expect(done.clipboard?.length).toBe(S(1))
    expect(done.changed).toBe(false)
    expect(doc.length).toBe(S(4))
    // the copy pastes back the very samples of 1–2 s
    await ok(doc, [{ op: 'paste', at: 0 }], { clipboard: done.clipboard })
    expect([...all(doc, id).subarray(0, S(1))]).toEqual([...left.subarray(S(1), S(2))])
  })

  it('paste inserts the clipboard at a time, or over the selected range', async () => {
    const { doc, id, left } = rampDoc()
    const { clipboard } = await ok(doc, [{ op: 'copy', from: 0, to: 0.5 }])
    const at = await ok(doc, [{ op: 'paste', at: 2 }], { clipboard })
    expect(doc.length).toBe(S(4.5))
    const out = all(doc, id)
    expect([...out.subarray(S(2), S(2.5))]).toEqual([...left.subarray(0, S(0.5))])
    expect(out[S(2.5)]).toBe(left[S(2)])
    expect(at.selection).toEqual({ track: id, start: S(2), end: S(2.5) })
    undoesTo(doc, id, left)
    // over a selection: the range is replaced, the length grows by the difference
    await ok(doc, [{ op: 'paste' }], {
      clipboard,
      selection: { track: id, start: S(1), end: S(3) },
    })
    expect(doc.length).toBe(S(2.5))
    expect(all(doc, id)[S(1)]).toBe(left[0])
    // nothing on the clipboard is refused
    const empty = await applyAudioOps(doc, [{ op: 'paste' }])
    expect(empty).toMatchObject({ failure: { index: 0, op: 'paste', reason: 'op_rejected' } })
  })

  it('paste at a cursor past the end of the track keeps the cursor, with silence before it', async () => {
    const { doc, id, left } = rampDoc()
    const { clipboard } = await ok(doc, [{ op: 'copy', from: 1, to: 2 }])
    const past = await ok(doc, [{ op: 'paste' }], {
      clipboard,
      selection: { track: id, start: S(6), end: S(6) },
    })
    expect(past.selection).toEqual({ track: id, start: S(6), end: S(7) })
    expect(doc.trackEnd(id)).toBe(S(7))
    const out = all(doc, id)
    expect(out.subarray(S(4), S(6)).every((v) => v === 0)).toBe(true)
    expect([...out.subarray(S(6))]).toEqual([...left.subarray(S(1), S(2))])
    undoesTo(doc, id, left)
    // an empty track beside it
    const empty = doc.addTrack('Second').id
    await ok(doc, [{ op: 'paste' }], {
      clipboard,
      selection: { track: empty, start: S(3), end: S(3) },
    })
    expect(doc.trackEnd(empty)).toBe(S(4))
  })

  it('delete removes the range in seconds and leaves the cursor there', async () => {
    const { doc, id, left } = rampDoc()
    const done = await ok(doc, [{ op: 'delete', from: 1, to: 2 }])
    expect(doc.length).toBe(S(3))
    const out = all(doc, id)
    expect(out[S(1) - 1]).toBe(left[S(1) - 1])
    expect(out[S(1)]).toBe(left[S(2)])
    expect(done.selection).toEqual({ track: id, start: S(1), end: S(1) })
    expect(done.clipboard).toBeUndefined()
    undoesTo(doc, id, left)
  })

  it('trim keeps the range in seconds and selects all that is left', async () => {
    const { doc, id, left } = rampDoc()
    const done = await ok(doc, [{ op: 'trim', from: 0.5, to: 1.5 }])
    expect([...all(doc, id)]).toEqual([...left.subarray(S(0.5), S(1.5))])
    expect(done.selection).toEqual({ track: id, start: 0, end: S(1) })
    undoesTo(doc, id, left)
  })

  it('split cuts the clip at a time and keeps every sample', async () => {
    const { doc, id, left } = rampDoc()
    await ok(doc, [{ op: 'split', at: 1.25 }])
    const clips = doc.track(id).clips
    expect(clips.map((c) => [c.at, c.length])).toEqual([
      [0, S(1.25)],
      [S(1.25), S(4) - S(1.25)],
    ])
    expect([...all(doc, id)]).toEqual([...left])
    expect(doc.undo()).toBe(true)
    expect(doc.track(id).clips).toHaveLength(1)
  })

  it('join appends the loaded file to the end of the track', async () => {
    const { doc, id, left } = rampDoc()
    const more = new Float32Array(S(1)).fill(0.25)
    const load = async (file: string) => {
      expect(file).toBe('more.wav')
      return [more, more.slice()]
    }
    await ok(doc, [{ op: 'join', file: 'more.wav' }], { load })
    expect(doc.length).toBe(S(5))
    const out = all(doc, id)
    expect([...out.subarray(0, S(4))]).toEqual([...left])
    expect(out[S(4)]).toBe(0.25)
    expect(out[S(5) - 1]).toBe(0.25)
    undoesTo(doc, id, left)
    // a file that cannot be read is refused with its reason
    const bad = await applyAudioOps(doc, [{ op: 'join', file: 'x.wav' }], {
      load: () => Promise.reject(new Error('no such file')),
    })
    expect(bad).toMatchObject({ failure: { index: 0, op: 'join' } })
    expect('failure' in bad && bad.failure.error).toContain('no such file')
  })

  it('silence zeroes the range only and keeps the length', async () => {
    const { doc, id, left } = rampDoc()
    await ok(doc, [{ op: 'silence', from: 1, to: 2 }])
    const out = all(doc, id)
    expect(doc.length).toBe(S(4))
    expect(peak(out, S(1), S(2))).toBe(0)
    expect(out[S(1) - 1]).toBe(left[S(1) - 1])
    expect(out[S(2)]).toBe(left[S(2)])
    undoesTo(doc, id, left)
  })

  it('gain raises the range by its dB and nothing else', async () => {
    const { doc, id, left } = sineDoc()
    await ok(doc, [{ op: 'gain', from: 1, to: 2, db: 6 }])
    const out = all(doc, id)
    expect(peak(out, S(1), S(2))).toBeCloseTo(0.5 * 10 ** (6 / 20), 3)
    expect(peak(out, 0, S(1))).toBeCloseTo(0.5, 3)
    expect(peak(out, S(2), S(4))).toBeCloseTo(0.5, 3)
    undoesTo(doc, id, left)
  })

  it('fadeOut ends the range at silence and leaves what is before it', async () => {
    const { doc, id, left } = sineDoc()
    await ok(doc, [{ op: 'fadeOut', from: 3 }])
    const out = all(doc, id)
    expect(Math.abs(out[S(4) - 1]!)).toBeLessThan(0.001)
    expect(peak(out, S(3), S(3.1))).toBeGreaterThan(0.45)
    expect([...out.subarray(0, S(3))]).toEqual([...left.subarray(0, S(3))])
    undoesTo(doc, id, left)
  })

  it('fadeIn ramps the range up from silence, leaves the rest, and one undo restores it', async () => {
    // a constant level, so every sample shows the gain the fade applied
    const left = new Float32Array(S(4)).fill(0.5)
    const doc = AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
    const id = doc.tracks[0]!.id
    await ok(doc, [{ op: 'fadeIn', from: 1, to: 3 }])
    const out = all(doc, id)
    expect(doc.length).toBe(S(4))
    // silent at `from`, half way up in the middle, rising throughout, full at the end
    expect(out[S(1)]).toBe(0)
    expect(out[S(2)]).toBeCloseTo(0.25, 3)
    expect(out[S(1.5)]!).toBeLessThan(out[S(2)]!)
    expect(out[S(2)]!).toBeLessThan(out[S(2.5)]!)
    expect(out[S(3) - 1]).toBeCloseTo(0.5, 6)
    // before `from` and after `to` untouched
    expect([...out.subarray(0, S(1))]).toEqual([...left.subarray(0, S(1))])
    expect([...out.subarray(S(3))]).toEqual([...left.subarray(S(3))])
    // the other channel is faded the same way
    expect(doc.renderTrack(id, 0, S(4))[1]![S(2)]).toBeCloseTo(0.25, 3)
    undoesTo(doc, id, left)
    expect(doc.canUndo).toBe(false)
  })

  it('loudnessMatch brings the range to the target and refuses a silent range', async () => {
    const { doc, id } = sineDoc(440, 4, 0.05)
    const quiet = rms(all(doc, id))
    await ok(doc, [{ op: 'loudnessMatch', lufs: -16 }])
    expect(rms(all(doc, id))).toBeGreaterThan(quiet * 2)
    const silent = AudioDoc.fromChannels([new Float32Array(S(2))], RATE, 'Silence')
    const refused = await applyAudioOps(silent, [{ op: 'loudnessMatch', lufs: -16 }])
    expect(refused).toMatchObject({ failure: { op: 'loudnessMatch', reason: 'op_rejected' } })
  })

  it('noiseReduction takes its profile from the given seconds and lowers the noise', async () => {
    // one second of noise alone, then the noise under a tone
    const hiss = noise(S(4), 0.05)
    const voice = sine(440, 4, RATE, 0.4)
    const mixed = hiss.map((v, i) => (i < S(1) ? v : v + voice[i]!))
    const doc = AudioDoc.fromChannels([mixed], RATE, 'Voice')
    const id = doc.tracks[0]!.id
    const before = rms(mixed, 0, S(1))
    await ok(doc, [{ op: 'noiseReduction', profileFrom: 0, profileTo: 1, reductionDb: 24 }])
    const out = all(doc, id)
    expect(out.length).toBe(S(4))
    expect(rms(out, S(0.2), S(0.8))).toBeLessThan(before / 3)
    // the tone survives
    expect(tone(out, 440, RATE, S(2), S(3))).toBeGreaterThan(0.3)
    // without a profile it is refused
    const refused = await applyAudioOps(doc, [{ op: 'noiseReduction' }])
    expect(refused).toMatchObject({ failure: { op: 'noiseReduction' } })
  })

  it("the guide marks the noise sample required; the editor's own profile still stands in for it", async () => {
    const op = audioOpCatalogBody().ops.find((o) => o.op === 'noiseReduction')!
    expect(op.schema?.required).toEqual(expect.arrayContaining(['profileFrom', 'profileTo']))
    expect(op.signature).not.toMatch(/profileFrom\?|profileTo\?/)
    const hiss = noise(S(2), 0.05)
    const doc = AudioDoc.fromChannels([hiss], RATE, 'Voice')
    const env: AudioOpEnv = { noiseProfile: [hiss.slice(0, S(1))] }
    await ok(doc, [{ op: 'noiseReduction', reductionDb: 24 }], env)
    expect(rms(all(doc, doc.tracks[0]!.id), S(0.2), S(0.8))).toBeLessThan(0.05 / 3)
  })

  it('removeSilence drops the quiet stretch longer than the minimum', async () => {
    const tone1 = sine(440, 1, RATE)
    const gap = new Float32Array(S(1))
    const doc = AudioDoc.fromChannels(
      [Float32Array.from([...tone1, ...gap, ...tone1])],
      RATE,
      'Voice',
    )
    const id = doc.tracks[0]!.id
    await ok(doc, [{ op: 'removeSilence', thresholdDb: -50, minLength: 0.5 }])
    expect(doc.trackEnd(id)).toBeLessThan(S(2.6))
    expect(doc.trackEnd(id)).toBeGreaterThanOrEqual(S(2))
  })

  it('eq boosts the band it is given on the range', async () => {
    // the field names reach their bands: low (below its shelf) and mid (its centre)
    for (const [field, freq] of [
      ['low', 30],
      ['mid', 1500],
    ] as const) {
      const { doc, id } = sineDoc(freq, 2, 0.1)
      const before = tone(all(doc, id), freq, RATE, S(0.5), S(1.5))
      await ok(doc, [{ op: 'eq', [field]: 9 }])
      expect(tone(all(doc, id), freq, RATE, S(0.5), S(1.5))).toBeGreaterThan(before * 2)
    }
  })

  it('tempo at 200 % halves the range and keeps the pitch', async () => {
    const { doc, id, left } = sineDoc(440, 2)
    const done = await ok(doc, [{ op: 'tempo', speed: 200 }])
    expect(Math.abs(doc.trackEnd(id) - S(1))).toBeLessThanOrEqual(RATE / 100)
    expect(frequency(all(doc, id), RATE, S(0.2), S(0.8))).toBeCloseTo(440, -1)
    expect(done.selection).toEqual({ track: id, start: 0, end: doc.trackEnd(id) })
    undoesTo(doc, id, left)
  })

  it('pitch moves the frequency by its semitones and keeps the length', async () => {
    const { doc, id } = sineDoc(440, 2)
    await ok(doc, [{ op: 'pitch', semitones: 12 }])
    expect(doc.trackEnd(id)).toBe(S(2))
    expect(frequency(all(doc, id), RATE, S(0.5), S(1.5))).toBeCloseTo(880, -1)
  })

  it('reverse turns the range round and leaves the rest', async () => {
    const { doc, id, left } = rampDoc()
    await ok(doc, [{ op: 'reverse', from: 1, to: 2 }])
    const out = all(doc, id)
    expect(out[S(1)]).toBe(left[S(2) - 1])
    expect(out[S(2) - 1]).toBe(left[S(1)])
    expect(out[S(2)]).toBe(left[S(2)])
    undoesTo(doc, id, left)
  })

  it('addTrack adds an empty track, or one holding a file from a time', async () => {
    const { doc } = rampDoc()
    const empty = await ok(doc, [{ op: 'addTrack', name: 'Music' }])
    expect(doc.tracks.map((t) => t.name)).toEqual(['Voice', 'Music'])
    expect(doc.trackEnd(empty.selection.track)).toBe(0)
    const more = new Float32Array(S(1)).fill(0.5)
    const filled = await ok(doc, [{ op: 'addTrack', file: 'a.wav', at: 2 }], {
      load: async () => [more, more.slice()],
    })
    const added = doc.track(filled.selection.track)
    expect(added.name).toBe('Track 3')
    expect(added.clips.map((c) => [c.at, c.length])).toEqual([[S(2), S(1)]])
    expect(filled.selection).toEqual({ track: added.id, start: S(2), end: S(3) })
    expect(doc.undo()).toBe(true)
    expect(doc.tracks).toHaveLength(2)
  })

  it('removeTrack removes the named track and moves the selection off it', async () => {
    const { doc, id } = rampDoc()
    const { selection } = await ok(doc, [{ op: 'addTrack', name: 'Music' }])
    const done = await ok(doc, [{ op: 'removeTrack', track: selection.track }], { selection })
    expect(doc.tracks.map((t) => t.id)).toEqual([id])
    expect(done.selection.track).toBe(id)
    expect(doc.undo()).toBe(true)
    expect(doc.tracks).toHaveLength(2)
  })

  it("setTrack changes the track's name, volume, mute, solo and ducking", async () => {
    const { doc, id } = rampDoc()
    const ducking = { amount: 0.5, attack: 0.1, release: 0.3 }
    await ok(doc, [
      { op: 'setTrack', name: 'Narration', volume: 0.5, mute: true, solo: true, ducking },
    ])
    expect(doc.track(id)).toMatchObject({
      name: 'Narration',
      volume: 0.5,
      mute: true,
      solo: true,
      ducking,
    })
    // null turns ducking off
    await ok(doc, [{ op: 'setTrack', ducking: null }])
    expect(doc.track(id).ducking).toBeUndefined()
    const refused = await applyAudioOps(doc, [{ op: 'setTrack' }])
    expect(refused).toMatchObject({ failure: { op: 'setTrack', reason: 'op_rejected' } })
  })
})
