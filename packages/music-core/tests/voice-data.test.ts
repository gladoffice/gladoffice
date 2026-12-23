// SPDX-License-Identifier: Apache-2.0
// Instrument sounds as data (docs/spec/music.md; docs/format/gladmusic.md, Kept instrument
// sounds): every preset is voice data, a file may keep its tracks' voices, and the reader
// checks them strictly.
import { readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  PRESET_NAMES,
  applyMusicOps,
  checkScore,
  defaultParams,
  isMusicPackage,
  newScore,
  parseMusicFile,
  readMusicFile,
  renderScore,
  serializeText,
  trackVoice,
  type MusicDoc,
} from '../src'
import Ajv2020 from 'ajv/dist/2020'
import { readMusicPackage } from '../src/file-package'
import { scoreText } from '../src/score-text'
import { gladmusicSchema } from '../src/file-schema'
import { instrumentSpecs } from '../src/played-track'
import { CORE_VOICES } from '../src/synth/core-voices'
import { mulberry32 } from '../src/synth/prng'
import { ENGINE_VERSION, presetVoice, type VoiceData } from '../src/synth/voice-data'
// the strict check of kept voices loads on use (voice-check-lazy.test.ts); here it is loaded
import { validateVoice } from '../src/synth/voice-check'
import { renderVoice, renderVoiceData, voiceDataSamples } from '../src/synth/voice-render'

const kept = (doc: MusicDoc): MusicDoc => {
  const result = applyMusicOps(doc, [{ op: 'setMaster', keepSounds: true }])
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
/** A new score keeping its sounds, as file JSON, with one track's voice changed by `edit`. */
const withVoice = (edit: (voice: Record<string, any>, instrument: Record<string, any>) => void) => {
  const file = JSON.parse(serializeText(kept(newScore())))
  const instrument = file.tracks.find((t: { id: string }) => t.id === 'arp').instrument
  edit(instrument.voice, instrument)
  return JSON.stringify(file)
}
const render = (doc: MusicDoc) => renderScore(doc, { to: 3, sampleRate: 22_050 })

describe('instrument sounds as data', () => {
  it('every preset is voice data the strict validator accepts', () => {
    for (const preset of PRESET_NAMES) {
      const voice = JSON.parse(JSON.stringify(presetVoice(preset)))
      expect(() => validateVoice(voice, ENGINE_VERSION, preset), preset).not.toThrow()
    }
    // the eight original presets are graphs; every other preset names its model
    const graphs = PRESET_NAMES.filter((p) => !presetVoice(p).nodes[0]!.type.startsWith('model:'))
    expect(graphs.sort()).toEqual(Object.keys(CORE_VOICES).sort())
    // the format page's example is the pluck preset's own voice
    const page = readFileSync(new URL('../../../docs/format/gladmusic.md', import.meta.url), 'utf8')
    const example = JSON.parse(/```jsonc\n(\{\n {2}"preset"[\s\S]*?)```/.exec(page)![1]!)
    expect(example.voice).toEqual(JSON.parse(JSON.stringify(CORE_VOICES.pluck)))
  })

  it('a kept voice renders exactly as its preset', () => {
    const doc = newScore()
    const a = render(doc)
    const b = render(kept(doc))
    expect(b.left).toEqual(a.left)
    expect(b.right).toEqual(a.right)
    expect(a.left.some((x) => x !== 0)).toBe(true)
  })

  it('a track that keeps its sound round-trips through the file', () => {
    const doc = kept(newScore())
    const text = serializeText(doc)
    const file = JSON.parse(text)
    expect(file.minor).toBe(1)
    for (const track of file.tracks) {
      expect(track.instrument.engine).toBe(ENGINE_VERSION)
      expect(track.instrument.voice).toEqual(presetVoice(track.instrument.preset))
    }
    const read = parseMusicFile(text)
    expect(read).toEqual(doc)
    expect(serializeText(read)).toBe(text)
    expect(checkScore(read)).toEqual([])
  })

  it('a file without kept sounds is written as 2.0, with them as 2.1', () => {
    const plain = JSON.parse(serializeText(newScore()))
    expect(plain).not.toHaveProperty('minor')
    expect(JSON.stringify(plain)).not.toContain('"voice"')
    expect(JSON.parse(serializeText(kept(newScore()))).minor).toBe(1)
  })

  it('a kept sound plays the same after the app’s preset changes', () => {
    const doc = parseMusicFile(serializeText(kept(newScore())))
    const arp = doc.tracks.find((t) => t.id === 'arp')!
    const play = (track: typeof arp) => {
      const { voice, params } = trackVoice(track)
      return renderVoiceData(voice, params, [60, 64], 0.5, 0.8, 22_050, mulberry32(3))
    }
    const unkept = { ...arp, instrument: { preset: arp.instrument.preset, params: {} } }
    const before = play(arp)
    const presetBefore = play(unkept)
    // a later version changes the pluck preset's attack
    const envelope = CORE_VOICES.pluck.nodes[1] as { attack: number }
    const attack = envelope.attack
    envelope.attack = 0.2
    try {
      expect(play(arp)).toEqual(before)
      expect(play(unkept)).not.toEqual(presetBefore)
    } finally {
      envelope.attack = attack
    }
  })

  it('bad voice data is refused with its path', () => {
    const refused = (edit: Parameters<typeof withVoice>[0], message: string) =>
      expect(() => parseMusicFile(withVoice(edit))).toThrow(message)
    const at = 'tracks[2].instrument'
    refused((v) => (v.nodes[1].release = 99), `${at}.voice.nodes[1].release: 99 is outside 0-30`)
    refused((v) => (v.nodes[1].extra = 1), `${at}.voice.nodes[1].extra: unknown field`)
    refused(
      (v) => (v.nodes[1].in = 'later'),
      `${at}.voice.nodes[1].in: an input names an earlier node`,
    )
    refused((v) => (v.nodes[0].count = { param: 'missing' }), 'is not a parameter of the voice')
    refused(
      (v) => (v.params.harmonics.max = 500),
      `${at}.voice.nodes[0].count: parameter "harmonics" ranges 1-500, outside 1-64`,
    )
    refused(
      (v) =>
        (v.nodes = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}`, type: 'noise', diff: 0 }))),
      'expected 1 to 32 nodes',
    )
    refused((v) => (v.nodes[0].id = 'out'), 'duplicate node id')
    refused((v) => (v.code = 'alert(1)'), `${at}.voice.code: unknown field`)
    refused((v) => (v.nodes[0].count = Number.MAX_VALUE), 'expected a number or {"param": name}')
    refused(
      (v) => (v.params.big = { default: 0, min: 0, max: 1, note: 'x'.repeat(70_000) }),
      'a voice is at most',
    )
    refused((v) => (v.seconds = { ring: 60, per: 1 }), 'ring / per is at most 30 seconds')
    refused((_, i) => delete i.engine, `${at}: engine and voice come together`)
  })

  it('an unknown node type keeps the voice and plays the preset with a notice', () => {
    const text = withVoice((v) =>
      v.nodes.push({ id: 'shimmer', type: 'granular', in: 'out', grains: 64 }),
    )
    const doc = parseMusicFile(text)
    const arp = doc.tracks.find((t) => t.id === 'arp')!
    expect(trackVoice(arp).voice).toBe(presetVoice('pluck'))
    expect(checkScore(doc)).toEqual([
      expect.objectContaining({
        code: 'voice-unplayable',
        track: 'arp',
        value: 'node',
        preset: 'pluck',
      }),
    ])
    // kept as written, so a save loses nothing
    expect(JSON.parse(serializeText(doc))).toEqual(JSON.parse(text))
  })

  it('a newer engine keeps the voice and plays the preset with a notice', () => {
    const text = withVoice((v, i) => {
      i.engine = 2
      v.nodes[0].anything = 'a newer engine’s field'
    })
    const doc = parseMusicFile(text)
    expect(checkScore(doc)).toEqual([
      expect.objectContaining({ code: 'voice-unplayable', value: 'engine', parameter: '2' }),
    ])
    expect(JSON.parse(serializeText(doc))).toEqual(JSON.parse(text))
  })

  it('a sampler voice opens with the sampled-instruments notice', () => {
    const sampler = {
      id: 'out',
      type: 'sampler',
      zones: [{ sample: 'samples/c4.flac', root: 60, keys: [55, 66], velocities: [0, 1] }],
    }
    const doc = parseMusicFile(withVoice((v) => (v.nodes = [sampler])))
    const [issue] = checkScore(doc)
    expect(issue).toMatchObject({ code: 'voice-unplayable', value: 'sampler', preset: 'pluck' })
    expect(issue!.message).toContain(
      'this file uses sampled instruments, which this version cannot play yet',
    )
    expect(render(doc).left.some((x) => x !== 0)).toBe(true)
  })

  it('a .gladmusic package opens its score read-only with the sampled-instruments notice', () => {
    const score = withVoice((v) => (v.nodes = [{ id: 'out', type: 'sampler', zones: [] }]))
    const bytes = zipSync({
      'score.gladmusic': strToU8(score),
      'samples/c4.flac': new Uint8Array([1, 2, 3]),
    })
    expect(isMusicPackage(bytes)).toBe(true)
    expect(isMusicPackage(strToU8(score))).toBe(false)
    const read = readMusicPackage(bytes)
    expect(read.packaged).toBe(true)
    expect(read.doc).toEqual(parseMusicFile(score))
    expect(checkScore(read.doc)[0]!.code).toBe('voice-unplayable')
    // the strict gate leaves a package to its reader, which loads on use
    expect(() => readMusicFile(bytes)).toThrow('read it with readMusicPackage')
    expect(() => readMusicPackage(zipSync({ 'other.json': strToU8('{}') }))).toThrow(
      'not a .gladmusic package: it has no score.gladmusic',
    )
  })

  it('setMaster keepSounds keeps every track’s voice and removes them again', () => {
    const doc = kept(newScore())
    expect(
      doc.tracks.every((t) => t.instrument.engine === ENGINE_VERSION && t.instrument.voice),
    ).toBe(true)
    // a new track and a new preset keep theirs too
    const more = applyMusicOps(doc, [
      { op: 'addTrack', role: 'bass' },
      { op: 'setTrackInstrument', track: 'arp', preset: 'violin' },
    ])
    if ('failure' in more) throw new Error(more.failure.error)
    expect(more.doc.tracks.every((t) => t.instrument.voice)).toBe(true)
    expect(more.doc.tracks.find((t) => t.id === 'arp')!.instrument.voice).toEqual(
      presetVoice('violin'),
    )
    const off = applyMusicOps(more.doc, [{ op: 'setMaster', keepSounds: false }])
    if ('failure' in off) throw new Error(off.failure.error)
    expect(off.doc.tracks.some((t) => t.instrument.voice || t.instrument.engine)).toBe(false)
  })

  it('a new preset on the only track keeps the song keeping its sounds', () => {
    const one = newScore()
    one.tracks = [one.tracks[0]!]
    for (const s of one.sections)
      s.bars = s.bars.map((b) => ({
        ...b,
        notes: { [one.tracks[0]!.id]: b.notes[one.tracks[0]!.id] ?? [] },
      }))
    const changed = applyMusicOps(kept(one), [
      { op: 'setTrackInstrument', track: one.tracks[0]!.id, preset: 'violin' },
    ])
    if ('failure' in changed) throw new Error(changed.failure.error)
    expect(changed.doc.tracks[0]!.instrument.voice).toEqual(presetVoice('violin'))
    expect(JSON.parse(serializeText(changed.doc)).minor).toBe(1)
  })

  it('a kept voice takes its own parameters in the panel and in setTrackInstrument', () => {
    const doc = parseMusicFile(
      withVoice((v, i) => {
        v.params.brightness = { default: 0.5, min: 0, max: 1, step: 0.001 }
        i.preset = 'pluckDeluxe'
      }),
    )
    const arp = doc.tracks.find((t) => t.id === 'arp')!
    expect(Object.keys(instrumentSpecs(arp))).toContain('brightness')
    const edited = applyMusicOps(doc, [
      { op: 'setTrackInstrument', track: 'arp', params: { brightness: 0.123456789 } },
    ])
    if ('failure' in edited) throw new Error(edited.failure.error)
    // written at full precision: a kept voice's step may be finer than six decimals
    const again = parseMusicFile(serializeText(edited.doc))
    expect(again.tracks.find((t) => t.id === 'arp')!.instrument.params.brightness).toBe(0.123456789)
    // a replacement preset takes the preset's own parameters again
    const replaced = applyMusicOps(edited.doc, [
      { op: 'setTrackInstrument', track: 'arp', preset: 'pluck', params: { brightness: 0.2 } },
    ])
    expect('failure' in replaced).toBe(true)
  })

  it('a kept voice’s parameter out of its range plays clamped with a warning', () => {
    const doc = parseMusicFile(
      withVoice((v, i) => {
        v.params.brightness = { default: 0.5, min: 0, max: 1, step: 0.001 }
        i.preset = 'pluckDeluxe'
        i.params.brightness = 1.5
      }),
    )
    const arp = doc.tracks.find((t) => t.id === 'arp')!
    expect(arp.instrument.params.brightness).toBe(1.5)
    expect(trackVoice(arp).params.brightness).toBe(1)
    expect(
      checkScore(doc).filter((i) => i.code === 'param-range' && i.scope === 'instrument'),
    ).toEqual([
      expect.objectContaining({ severity: 'warning', track: 'arp', parameter: 'brightness' }),
    ])
  })

  it('the reader and the JSON Schema agree on kept voices', () => {
    const validate = new Ajv2020({ strict: true }).compile(gladmusicSchema('https://x/s.json'))
    const text = serializeText(kept(newScore()))
    expect(validate(JSON.parse(text))).toBe(true)
    const noMinor = JSON.parse(text)
    delete noMinor.minor
    expect(validate(noMinor)).toBe(false)
    expect(() => parseMusicFile(JSON.stringify(noMinor))).toThrow('needs "minor": 1')
    const engineOnly = JSON.parse(text)
    delete engineOnly.tracks[0].instrument.voice
    expect(validate(engineOnly)).toBe(false)
    expect(() => parseMusicFile(JSON.stringify(engineOnly))).toThrow(
      'engine and voice come together',
    )
  })

  it("music_read shows a kept voice's own parameters", () => {
    const doc = parseMusicFile(
      withVoice((v) => (v.params.airMix = { default: 0.25, min: 0, max: 0.5 })),
    )
    expect(scoreText(doc)).toMatch(/- arp "[^"]*" \(auto arp\): \w+ \{[^}]*"airMix":0\.25/)
  })

  it("one note's buffers stay under 256 MiB: a longer note is cut", () => {
    // seven noise sources and their mix: eight nodes' samples at once
    const sources = Array.from({ length: 7 }, (_, i) => ({ id: `n${i}`, type: 'noise', diff: 0 }))
    const voice = {
      params: {},
      pitches: 'once',
      seconds: { hold: 1, plus: 0 },
      nodes: [
        ...sources,
        { id: 'a', type: 'mix', in: sources.map((s) => s.id) },
        { id: 'out', type: 'gain', in: 'a', gain: 1 },
      ],
    }
    expect(() => validateVoice(voice, ENGINE_VERSION, 'v')).not.toThrow()
    // a 20-minute note at 44.1 kHz would need 8 × 53 M samples; it is cut at 2^25 over the
    // voice's 8 buffers, the sum of the pitches and a node's working buffer
    const sound = renderVoiceData(voice as never, {}, [60], 1200, 1, 44_100, mulberry32(1))
    expect(sound.length).toBe(Math.floor(2 ** 25 / 10))
    // a single model node keeps three buffers: its own, its working one and the pitch sum
    const one = { ...voice, nodes: [{ id: 'out', type: 'noise', diff: 0 }] }
    expect(voiceDataSamples(one as never, {}, 1200, false, 44_100)).toBe(Math.floor(2 ** 25 / 3))
    // a short note is not touched
    expect(renderVoiceData(voice as never, {}, [60], 0.5, 1, 8000, mulberry32(1)).length).toBe(4000)
  })

  it('the 64 KiB of a voice are UTF-8 bytes', () => {
    const big = {
      pitches: 'once',
      seconds: { hold: 1 },
      params: {},
      nodes: [],
      note: '音'.repeat(30_000),
    }
    // a newer engine's voice is kept unread, but its size is checked
    expect(() => validateVoice(big, ENGINE_VERSION + 1, 'v')).toThrow('at most 65536 bytes')
  })

  it('a voice needs few buffers at once and no node nobody reads', () => {
    const at = 'tracks[2].instrument.voice'
    expect(() =>
      parseMusicFile(
        withVoice((v) => v.nodes.splice(1, 0, { id: 'unused', type: 'noise', diff: 0 })),
      ),
    ).toThrow(`${at}.nodes[1]: no later node reads this node`)
    const sources = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, type: 'noise', diff: 0 }))
    const mixes = [
      { id: 'a', type: 'mix', in: sources.slice(0, 9).map((s) => s.id) },
      { id: 'out', type: 'gain', in: 'a', gain: 1 },
    ]
    expect(() => parseMusicFile(withVoice((v) => (v.nodes = [...sources, ...mixes])))).toThrow(
      "at most 8 nodes' samples are needed at once",
    )
  })

  it('a thin pulse has no constant offset and makes no step where a note starts or ends', () => {
    const sr = 44_100
    const midi = 57 // 220 Hz: a period is 200.45 samples
    const period = Math.round(sr / 220)
    for (const width of [0.05, 0.12, 0.88]) {
      const params = { ...defaultParams('squareLead'), width, vibratoDepth: 0 }
      const note = renderVoice('squareLead', params, [midi], 0.5, 1, sr, mulberry32(1))
      // the average over one period: what is left of the note without its pitch and overtones
      let sum = 0
      let largest = 0
      for (let i = 0; i < note.length + period; i++) {
        sum += (note[i] ?? 0) - (note[i - period] ?? 0)
        largest = Math.max(largest, Math.abs(sum / period))
      }
      expect(largest, `width ${width}`).toBeLessThan(0.05)
      const held = note.subarray(period * 10, period * 100)
      const mean = held.reduce((s, x) => s + x, 0) / held.length
      expect(Math.abs(mean), `width ${width}`).toBeLessThan(0.002)
      // the pulse itself is as high as before: 1 from its low to its high level
      expect(Math.max(...held) - Math.min(...held), `width ${width}`).toBeGreaterThan(0.85)
    }
    const declared: VoiceData = {
      params: {},
      pitches: 'each',
      seconds: { hold: 1 },
      nodes: [{ id: 'out', type: 'pulse', width: 0.1, vibratoDepth: 30, vibratoRate: 5 }],
    }
    const x = renderVoiceData(declared, {}, [midi], 1, 1, sr, mulberry32(1))
    expect(Math.abs(x.reduce((s, v) => s + v, 0) / x.length)).toBeLessThan(0.002)
  })

  it('a package reads its one score and never past its declared size', () => {
    const score = withVoice((v) => (v.nodes = [{ id: 'out', type: 'sampler', zones: [] }]))
    const twin = zipSync({ 'score.gladmusic': strToU8(score), 'score.gladmusiX': strToU8(score) })
    const rename = (bytes: Uint8Array, from: string, to: string) => {
      const out = bytes.slice()
      const a = strToU8(from)
      for (let i = 0; i + a.length <= out.length; i++)
        if (a.every((b, k) => out[i + k] === b)) out.set(strToU8(to), i)
      return out
    }
    expect(() => readMusicPackage(rename(twin, 'score.gladmusiX', 'score.gladmusic'))).toThrow(
      'holds one score.gladmusic',
    )
    // a central directory that understates the score's size
    const one = zipSync({ 'score.gladmusic': strToU8(score) })
    const view = new DataView(one.buffer)
    const central = one.findIndex(
      (_, i) => i + 4 <= one.length && view.getUint32(i, true) === 0x02014b50,
    )
    view.setUint32(central + 24, 100, true)
    expect(() => readMusicPackage(one)).toThrow('inflates past its declared size')
    view.setUint32(central + 24, 65 * 1024 * 1024, true)
    expect(() => readMusicPackage(one)).toThrow('larger than 64 MiB')
  })
})
