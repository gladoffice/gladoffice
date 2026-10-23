// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { createSoundPlayer, type AudioLike } from './player'
import { documentSounds, isEffectSound, soundKey, stepSounds } from './sounds'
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
  it('renders a built-in sound at the context rate, decodes an imported one, and caches both', async () => {
    const { ctx, started, decoded } = fakeAudio()
    const renderSfx = vi.fn((_id: string, rate: number) => new Float32Array(rate / 10))
    const files: string[] = []
    const player = createSoundPlayer({
      context: () => ctx,
      sfx: async () =>
        ({
          renderSfx,
          isRecorded: (id: string) => id === 'hammer',
          sfxFileUrl: (id: string, kind: string) => new URL(`https://x/${id}.${kind}`),
          fetchSfxFile: async (url: URL) => (files.push(url.pathname), new Uint8Array(7)),
        }) as never,
    })
    player.play('hammer')
    player.play('coin')
    player.play('coin')
    player.play({ name: 'a.wav', src: 'data:audio/wav;base64,UklGRg==' })
    await settle()
    expect(renderSfx).toHaveBeenCalledTimes(1)
    expect(renderSfx).toHaveBeenCalledWith('coin', 8000)
    // the recording is decoded from its Opus file
    expect(files).toEqual(['/hammer.ogg'])
    expect([...decoded].sort()).toEqual([4, 7])
    expect(started).toHaveLength(4)
    expect(ctx.resume).toHaveBeenCalled()
  })

  it('muted, it neither renders nor plays', async () => {
    const { ctx, started } = fakeAudio()
    const renderSfx = vi.fn(() => new Float32Array(10))
    const player = createSoundPlayer({
      context: () => ctx,
      sfx: async () => ({ renderSfx, isRecorded: () => false }) as never,
    })
    player.muted = true
    player.prepare(['pop'])
    player.play('pop')
    await settle()
    expect(renderSfx).not.toHaveBeenCalled()
    expect(started).toEqual([])
  })

  it('a sound ready more than half a second late stays silent', async () => {
    const { ctx, started } = fakeAudio()
    let now = 0
    const player = createSoundPlayer({
      context: () => ctx,
      now: () => now,
      sfx: async () => {
        now = 600
        return { renderSfx: () => new Float32Array(10), isRecorded: () => false } as never
      },
    })
    player.play('thud')
    await settle()
    expect(started).toEqual([])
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

it('every sound has a label key that names it', async () => {
  const { SFX } = await import('@gladoffice/music-core/sfx-ids')
  const { SOUND_LABELS } = await import('./sounds')
  for (const s of SFX) expect(SOUND_LABELS[s.id]).toBe(`${s.label}|sound`)
})

it('the steps of a group sound as they start, their delays summed', () => {
  const step = (delay: number, sound?: string) =>
    ({ id: 'a', effect: 'fade', duration: 400, delay, ...(sound ? { sound } : {}) }) as never
  expect(stepSounds([step(0, 'pop'), step(300), step(200, 'coin')])).toEqual([
    { at: 0, key: 'pop' },
    { at: 500, key: 'coin' },
  ])
})
