// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { createSoundPlayer, warmSounds, type AudioLike } from './player'
import { documentSounds, isEffectSound, nearSounds, soundKey, stepSounds } from './sounds'
import { createDocument, createPage, createShape } from '../utils/factory'

/** a Web Audio stand-in: what was started, from which buffer */
function fakeAudio() {
  const started: unknown[] = []
  const decoded: number[] = []
  const ctx: AudioLike = {
    sampleRate: 8000,
    state: 'suspended',
    resume: vi.fn(async () => undefined),
    createBuffer: (_c, length, rate) =>
      ({ length, sampleRate: rate, copyToChannel: vi.fn() }) as unknown as AudioBuffer,
    decodeAudioData: async (data) => {
      decoded.push(data.byteLength)
      return { length: data.byteLength } as unknown as AudioBuffer
    },
    createBufferSource: () => {
      const source = {
        buffer: null as unknown,
        connect: vi.fn(),
        start: () => started.push(source.buffer),
      }
      return source as unknown as AudioBufferSourceNode
    },
    destination: {} as AudioNode,
  }
  return { ctx, started, decoded }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('sound player', () => {
  it("the player renders built-in sounds at 48 kHz whatever the context's rate", async () => {
    const { ctx, started, decoded } = fakeAudio()
    const made: number[] = []
    const make = ctx.createBuffer
    ctx.createBuffer = (c, length, rate) => (made.push(rate), make(c, length, rate))
    const sfxSamples = vi.fn(async (_id: string, rate: number) => new Float32Array(rate / 10))
    const player = createSoundPlayer({
      context: () => ctx,
      sfx: async () => ({ sfxSamples }) as never,
    })
    player.play('coin')
    player.play('coin')
    player.play({ name: 'a.wav', src: 'data:audio/wav;base64,UklGRg==' })
    await settle()
    expect(sfxSamples).toHaveBeenCalledTimes(1)
    // the context runs at 8 kHz; the sound is rendered (and cached) at 48 kHz all the same
    expect(sfxSamples).toHaveBeenCalledWith('coin', 48_000)
    expect(made).toEqual([48_000])
    expect(decoded).toEqual([4])
    expect(started).toHaveLength(3)
    expect(ctx.resume).toHaveBeenCalled()
  })

  it('a built-in sound that could not load is tried again', async () => {
    const { ctx, started } = fakeAudio()
    const sfxSamples = vi
      .fn(async () => new Float32Array(10))
      .mockRejectedValueOnce(new Error('offline'))
    const player = createSoundPlayer({
      context: () => ctx,
      sfx: async () => ({ sfxSamples }) as never,
    })
    player.play('coin')
    await settle()
    expect(started).toEqual([])
    player.play('coin')
    await settle()
    expect(started).toHaveLength(1)
  })

  it('muted, it neither renders nor plays', async () => {
    const { ctx, started } = fakeAudio()
    const sfxSamples = vi.fn(async () => new Float32Array(10))
    const player = createSoundPlayer({
      context: () => ctx,
      sfx: async () => ({ sfxSamples }) as never,
    })
    player.muted = true
    player.prepare(['pop'])
    player.play('pop')
    await settle()
    expect(sfxSamples).not.toHaveBeenCalled()
    expect(started).toEqual([])
  })

  it('a sound more than 500 ms late is dropped', async () => {
    const { ctx, started } = fakeAudio()
    let now = 0
    const player = createSoundPlayer({
      context: () => ctx,
      now: () => now,
      sfx: async () => {
        now = 600
        return { sfxSamples: async () => new Float32Array(10) } as never
      },
    })
    player.play('thud')
    await settle()
    expect(started).toEqual([])
  })

  it("a page's sounds and the next page's are rendered when it is shown, in idle time", async () => {
    const doc = createDocument({ width: 800, height: 450 })
    const fx = (sound: unknown) =>
      ({ effect: 'fade', duration: 1, delay: 0, order: 0, trigger: 'auto', sound }) as never
    doc.pages[0]!.elements = [createShape({ animation: fx('pop') })]
    doc.pages.push({ ...createPage(), transitionSound: 'coin' })
    doc.pages.push({ ...createPage(), transitionSound: 'chime' })
    const imported = { name: 'x.wav', src: 'data:audio/wav;base64,UklGRg==' }
    doc.pages.push({ ...createPage(), transitionSound: imported as never })
    // the page shown and the next: pop and coin, not the chime two pages on
    expect(nearSounds(doc, 0)).toEqual(['pop', 'coin'])
    expect(nearSounds(doc, 2)).toEqual(['chime', imported])
    expect(nearSounds(doc, 3)).toEqual([imported])
    const sfxSamples = vi.fn(async () => new Float32Array(1))
    const idle: (() => void)[] = []
    const options = {
      sfx: async () => ({ sfxSamples }) as never,
      idle: (f: () => void) => idle.push(f),
    }
    warmSounds(nearSounds(doc, 0), options)
    await settle()
    // nothing renders until the browser is idle, then one sound a slice, at the player's rate
    expect(sfxSamples).not.toHaveBeenCalled()
    while (idle.length) idle.shift()!()
    await settle()
    expect(sfxSamples.mock.calls).toEqual([
      ['pop', 48_000],
      ['coin', 48_000],
    ])
    // a page without built-in sounds loads no sound code
    const sfx = vi.fn(async () => ({ sfxSamples }) as never)
    warmSounds(nearSounds(doc, 3), { sfx, idle: (f) => f() })
    warmSounds([], { sfx, idle: (f) => f() })
    await settle()
    expect(sfx).not.toHaveBeenCalled()
  })

  it('a show readies the sounds of the page it shows and the next, not the whole deck at once', async () => {
    const { ctx, started } = fakeAudio()
    const sfxSamples = vi.fn(async (_id: string) => new Float32Array(10))
    const idle: (() => void)[] = []
    const made = vi.fn(() => ctx)
    const player = createSoundPlayer({
      context: made,
      sfx: async () => ({ sfxSamples }) as never,
      idle: (f) => idle.push(f),
    })
    const doc = createDocument({ width: 800, height: 450 })
    doc.pages[0]!.transitionSound = 'pop'
    doc.pages.push({ ...createPage(), transitionSound: 'coin' })
    doc.pages.push({ ...createPage(), transitionSound: 'chime' })
    // shown: page 0; it readies pop and coin in idle time, never the chime two pages on
    player.prepare(nearSounds(doc, 0))
    await settle()
    // its AudioContext at once, in the window of the moment (the presenter's audience window)
    expect(made).toHaveBeenCalledTimes(1)
    expect(sfxSamples).not.toHaveBeenCalled()
    while (idle.length) idle.shift()!()
    await settle()
    expect(sfxSamples.mock.calls.map(([id]) => id)).toEqual(['pop', 'coin'])
    // its sound, asked for now, plays from what is ready
    player.play('pop')
    await settle()
    expect(started).toHaveLength(1)
    expect(sfxSamples).toHaveBeenCalledTimes(2)
  })

  it('collects the sounds a document plays, by key', () => {
    const wav = { name: 'x.wav', src: 'data:audio/wav;base64,UklGRg==' }
    const doc = createDocument({ width: 800, height: 450 })
    const fx = (sound: unknown, trigger: 'auto' | 'loop' = 'auto') =>
      ({ effect: 'fade', duration: 1, delay: 0, order: 0, trigger, sound }) as never
    doc.pages[0]!.transitionSound = 'chime'
    doc.pages[0]!.elements = [
      createShape({ animation: fx(wav) }),
      createShape({ animation: fx('boing', 'loop') }),
    ]
    doc.pages.push({ ...createPage(), transitionSound: 'chime' })
    const found = documentSounds(doc)
    expect([...found.keys()].sort()).toEqual(['chime', soundKey(wav)].sort())
    expect(isEffectSound({ name: 'x', src: 'https://a/b.wav' })).toBe(false)
  })
})

it('the steps of a group sound as they start, their delays summed', () => {
  const step = (delay: number, sound?: string) =>
    ({ id: 'a', effect: 'fade', duration: 400, delay, ...(sound ? { sound } : {}) }) as never
  expect(stepSounds([step(0, 'pop'), step(300), step(200, 'coin')])).toEqual([
    { at: 0, key: 'pop' },
    { at: 500, key: 'coin' },
  ])
})
