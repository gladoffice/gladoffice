// SPDX-License-Identifier: Apache-2.0
// The operation catalogue (docs/spec/audio.md, AI).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { checkAudio, describeAudio } from '../src/inspect'
import { AUDIO_OP_NAMES, applyAudioOps } from '../src/ops'
import { audioOpCatalogBody } from '../src/ops-catalog'
import { peak, sine } from './helpers'

const RATE = 8000

function doc(seconds = 4) {
  const left = sine(440, seconds, RATE)
  const one = AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
  // with a label, for the label ops
  const d = new AudioDoc(RATE, 2, one.tracks, [{ id: 'l1', at: 0, end: RATE, text: 'Intro' }])
  return { doc: d, id: d.tracks[0]!.id }
}

/** one valid op of each name, on a 4-second track */
const VALID: Record<string, Record<string, unknown>> = {
  cut: { from: 1, to: 2 },
  copy: { from: 1, to: 2 },
  paste: { at: 0 },
  delete: { from: 1, to: 2 },
  trim: { from: 1, to: 3 },
  split: { at: 2 },
  crossfade: { at: 2, length: 0.5 },
  join: { file: 'more.wav' },
  silence: { from: 0, to: 1 },
  setLength: { seconds: 3 },
  gate: { from: 1, to: 2 },
  gain: { db: -6 },
  normalize: { peakDb: -1 },
  fadeIn: { to: 1 },
  fadeOut: { from: 3 },
  loudnessMatch: { lufs: -20 },
  noiseReduction: { profileFrom: 0, profileTo: 1 },
  removeSilence: { thresholdDb: -50 },
  tempo: { speed: 120 },
  pitch: { semitones: 2 },
  eq: { low: 3 },
  reverse: {},
  replaceSound: { at: 0, file: 'new.wav' },
  addTrack: { name: 'Music' },
  removeTrack: {},
  setTrack: { volume: 0.5 },
  select: { from: 1, to: 2 },
  insertSound: { sound: 'click' },
  insertSynth: { recipe: 'tick', at: 1 },
  tts: { text: 'Hello.' },
  compressor: { thresholdDb: -20, ratio: 3 },
  limiter: { ceilingDb: -1 },
  reverb: { roomSize: 60 },
  echo: { delay: 0.25 },
  highPass: { frequency: 100, slope: 12 },
  lowPass: { frequency: 3000 },
  declick: { threshold: 8 },
  channels: { mode: 'mono' },
  speed: { speed: 150 },
  envelope: { points: [{ at: 0, db: -6 }] },
  setTrackCurve: { param: 'volume', points: [{ at: 0, value: -6 }] },
  addLabel: { text: 'Intro', at: 0, to: 1 },
  setLabel: { label: 'l1', text: 'Verse' },
  removeLabel: { label: 'l1' },
  setDocumentInfo: { title: 'Interview', authors: [{ name: 'Ana', role: 'artist' }] },
}

/** an input each op refuses, and a word the fault names */
const INVALID: Record<string, [Record<string, unknown>, string]> = {
  cut: [{ from: 2, to: 1 }, 'to'],
  copy: [{ from: -1 }, 'from'],
  paste: [{ at: 'x' }, 'at'],
  delete: [{ to: 99 }, 'end'],
  trim: [{ from: 1, to: 1 }, 'to'],
  split: [{ at: 99 }, 'at'],
  crossfade: [{ at: 1, length: 1.5 }, 'length'],
  join: [{}, 'file'],
  silence: [{ track: 'nope' }, 'track'],
  setLength: [{ seconds: 0 }, 'seconds'],
  gate: [{ from: 2, to: 1 }, 'to'],
  gain: [{ db: 99 }, 'db'],
  normalize: [{ peakDb: 3 }, 'peakDb'],
  fadeIn: [{ from: 'a' }, 'from'],
  fadeOut: [{ length: 1 }, 'length'],
  loudnessMatch: [{ lufs: 0 }, 'lufs'],
  noiseReduction: [{ reductionDb: 1 }, 'reductionDb'],
  removeSilence: [{ minLength: 0 }, 'minLength'],
  tempo: [{ speed: 10 }, 'speed'],
  pitch: [{ semitones: 1.5 }, 'semitones'],
  eq: [{ mid: 40 }, 'mid'],
  reverse: [{ from: 3, to: 2 }, 'to'],
  replaceSound: [{ at: 99, file: 'new.wav' }, 'at'],
  addTrack: [{ name: 5 }, 'name'],
  removeTrack: [{ track: 'nope' }, 'track'],
  setTrack: [{ volume: 3 }, 'volume'],
  select: [{ to: 99 }, 'end'],
  insertSound: [{ sound: 'klick' }, 'sound'],
  insertSynth: [{ recipe: 'tik' }, 'recipe'],
  tts: [{ text: 'Hello.', speed: 3 }, 'speed'],
  compressor: [{ ratio: 0.5 }, 'ratio'],
  limiter: [{ ceilingDb: 1 }, 'ceilingDb'],
  reverb: [{ mix: 150 }, 'mix'],
  echo: [{ delay: 0 }, 'delay'],
  highPass: [{ slope: 60 }, 'slope'],
  lowPass: [{ frequency: 5 }, 'frequency'],
  declick: [{ maxLength: 50 }, 'maxLength'],
  channels: [{ mode: 'stereo' }, 'mode'],
  speed: [{ speed: 300 }, 'speed'],
  envelope: [{ startDb: -100 }, 'startDb'],
  setTrackCurve: [{ param: 'pan', points: [{ at: 0, value: 2 }] }, 'points'],
  addLabel: [{ at: 1 }, 'text'],
  setLabel: [{ label: 'l1', at: 99 }, 'at'],
  removeLabel: [{ label: 'nope' }, 'label'],
  setDocumentInfo: [{ license: 'not a license!' }, 'license'],
}

describe('audio ops', () => {
  it('every op validates its input and names the fault', async () => {
    expect([...AUDIO_OP_NAMES].sort()).toEqual(Object.keys(VALID).sort())
    expect(Object.keys(INVALID).sort()).toEqual(Object.keys(VALID).sort())
    const load = async () => [sine(220, 1, RATE), sine(220, 1, RATE)]
    for (const name of AUDIO_OP_NAMES) {
      const good = doc()
      const env = {
        load,
        clipboard: good.doc.copy(good.id, 0, RATE),
        speak: async () => ({ audio: new Float32Array(240), sampleRate: 24000, words: [] }),
      }
      const ok = await applyAudioOps(good.doc, [{ op: name, ...VALID[name] }], env)
      expect('failure' in ok ? ok.failure : null, name).toBeNull()

      const bad = doc()
      const [input, word] = INVALID[name]!
      const result = await applyAudioOps(bad.doc, [{ op: name, ...input }], env)
      expect('failure' in result, name).toBe(true)
      if (!('failure' in result)) continue
      expect(result.failure).toMatchObject({ index: 0, op: name })
      expect(result.failure.error, name).toContain(word)
      expect(result.failure.usage, name).toContain(name)
      expect(bad.doc.canUndo, name).toBe(false)
    }
    // an unknown op suggests the nearest name
    const typo = await applyAudioOps(doc().doc, [{ op: 'normalise' }])
    expect(typo).toMatchObject({
      failure: { index: 0, reason: 'unknown_op', did_you_mean: 'normalize' },
    })
    // every op has a group, a note and a schema in the catalogue
    const catalog = audioOpCatalogBody()
    expect(catalog.domain).toBe('audio')
    expect(catalog.ops.map((e) => e.op).sort()).toEqual([...AUDIO_OP_NAMES].sort())
    for (const entry of catalog.ops) {
      expect(entry.note, entry.op).toBeTruthy()
      expect(entry.schema?.properties?.op, entry.op).toBeTruthy()
    }
  })

  it('a batch applies as one undo step or not at all', async () => {
    const { doc: d, id } = doc()
    const before = d.tracks
    const ok = await applyAudioOps(d, [
      { op: 'cut', from: 0, to: 1 },
      { op: 'fadeIn', from: 0, to: 0.5 },
      { op: 'normalize', peakDb: -3 },
    ])
    expect('failure' in ok).toBe(false)
    expect(d.length).toBe(3 * RATE)
    const out = d.renderTrack(id, 0, d.length)[0]!
    expect(out[0]).toBeCloseTo(0, 6)
    expect(peak(out)).toBeCloseTo(10 ** (-3 / 20), 3)
    if (!('failure' in ok)) {
      expect(ok.summary).toHaveLength(3)
      expect(ok.changed).toBe(true)
      expect(ok.clipboard?.length).toBe(RATE)
    }
    // one undo restores the document as it was before the batch
    expect(d.undo()).toBe(true)
    expect(d.tracks).toBe(before)
    expect(d.canUndo).toBe(false)

    // the second op fails: nothing changes, not even the first op's cut
    const failed = await applyAudioOps(d, [
      { op: 'cut', from: 0, to: 1 },
      { op: 'gain', db: 'loud' },
    ])
    expect(failed).toMatchObject({ failure: { index: 1, op: 'gain' } })
    expect(d.tracks).toBe(before)
    expect(d.canUndo).toBe(false)
  })

  it('crossfade overlaps the sound on both sides of the point and shortens the track', async () => {
    // 1 s at 0.5, then 1 s at 0.25 joined after it
    const d = AudioDoc.fromChannels([new Float32Array(RATE).fill(0.5)], RATE, 'Voice')
    const id = d.tracks[0]!.id
    const load = async () => [new Float32Array(RATE).fill(0.25)]
    expect('failure' in (await applyAudioOps(d, [{ op: 'join', file: 'b.wav' }], { load }))).toBe(
      false,
    )
    const before = d.tracks
    const result = await applyAudioOps(d, [{ op: 'crossfade', at: 1, length: 0.5 }])
    expect('failure' in result ? result.failure : null).toBeNull()
    expect(d.length).toBe(1.5 * RATE)
    const out = d.renderTrack(id, 0, d.length)[0]!
    // the first sound alone, then both at equal power, then the second alone
    expect(out[RATE / 4]).toBeCloseTo(0.5, 6)
    expect(out[RATE / 2]).toBeCloseTo(0.5, 2)
    expect(out[(3 * RATE) / 4]).toBeCloseTo(0.5 * Math.SQRT1_2 + 0.25 * Math.SQRT1_2, 2)
    expect(out[RATE - 1]).toBeCloseTo(0.25, 2)
    expect(out[(5 * RATE) / 4]).toBeCloseTo(0.25, 6)
    // the overlap is selected; one undo brings both parts back
    if (!('failure' in result))
      expect(result.selection).toEqual({ track: id, start: RATE / 2, end: RATE })
    expect(d.undo()).toBe(true)
    expect(d.tracks).toBe(before)
    // at the cursor when no `at` is given
    const cursor = await applyAudioOps(d, [{ op: 'crossfade', length: 0.25 }], {
      selection: { track: id, start: RATE, end: RATE },
    })
    expect('failure' in cursor).toBe(false)
    expect(d.length).toBe(1.75 * RATE)
  })

  it('insertSound puts a built-in sound in at the cursor as one undo step, or on a new track', async () => {
    const { renderSfx } = await import('@gladoffice/music-core/sfx')
    const { doc: d, id } = doc()
    const before = d.tracks
    const click = renderSfx('click', RATE)
    const result = await applyAudioOps(d, [{ op: 'insertSound', sound: 'click' }], {
      selection: { track: id, start: RATE, end: RATE },
    })
    expect('failure' in result ? result.failure : null).toBeNull()
    // in at the cursor, what follows moved later; the clip selected
    expect(d.trackEnd(id)).toBe(4 * RATE + click.length)
    if (!('failure' in result)) {
      expect(result.selection).toEqual({ track: id, start: RATE, end: RATE + click.length })
      expect(result.summary[0]).toContain('click')
    }
    const out = d.renderTrack(id, RATE, RATE + click.length)
    // mono, heard on both channels at its rendered samples
    expect(out).toHaveLength(2)
    for (const channel of out) expect(channel.every((x, i) => x === click[i]!)).toBe(true)
    // one undo takes it out
    expect(d.undo()).toBe(true)
    expect(d.tracks).toBe(before)
    // a did-you-mean for an unknown id
    const typo = await applyAudioOps(d, [{ op: 'insertSound', sound: 'chimes' }])
    expect(typo).toMatchObject({ failure: { index: 0, op: 'insertSound' } })
    if ('failure' in typo) expect(typo.failure.error).toContain('chime')
    // a document without tracks: a new track named after the sound, or as asked
    const empty = new AudioDoc(RATE, 1, [])
    const added = await applyAudioOps(empty, [{ op: 'insertSound', sound: 'pop', at: 0.5 }])
    expect('failure' in added).toBe(false)
    expect(empty.tracks).toHaveLength(1)
    expect(empty.tracks[0]!.name).toBe('Pop')
    expect(empty.tracks[0]!.clips[0]).toMatchObject({ at: RATE / 2 })
    // the op module holds no list of sounds (the Audio editor's first open stays without it):
    // the catalogue lists the ids only when its caller passes them
    const source = readFileSync(new URL('../src/ops.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/^import (?!type)[^\n]*music-core\/sfx/m)
    const field = (body: ReturnType<typeof audioOpCatalogBody>) =>
      body.ops.find((e) => e.op === 'insertSound')!.schema!.properties!.sound!
    expect(field(audioOpCatalogBody()).enum).toBeUndefined()
    expect(field(audioOpCatalogBody(['pop', 'thud'])).enum).toEqual(['pop', 'thud'])
    const named = new AudioDoc(RATE, 1, [])
    await applyAudioOps(named, [{ op: 'insertSound', sound: 'pop', name: 'Plopp' }])
    expect(named.tracks[0]!.name).toBe('Plopp')
  })

  it('describes and checks a document without its samples', () => {
    // one second of silence, two of a clipping tone, one of silence
    const loud = new Float32Array(4 * RATE)
    loud.set(sine(440, 2, RATE, 1.2), RATE)
    const d = AudioDoc.fromChannels([loud], RATE, 'Voice')
    const id = d.tracks[0]!.id
    const info = describeAudio(d, { track: id, start: RATE, end: 2 * RATE })
    expect(info).toMatchObject({ sampleRate: RATE, channels: 1, seconds: 4 })
    expect(info.selection).toEqual({ track: id, from: 1, to: 2 })
    expect(info.tracks[0]!.quiet).toEqual([
      { from: 0, to: 1 },
      { from: 3, to: 4 },
    ])
    expect(info.tracks[0]!.peakDb).toBeGreaterThan(0)
    expect(JSON.stringify(info).length).toBeLessThan(1000)
    const codes = checkAudio(d).map((i) => i.code)
    expect(codes).toEqual(
      expect.arrayContaining(['clipping', 'leading-silence', 'trailing-silence', 'loudness']),
    )
  })
})
