// SPDX-License-Identifier: MIT
// A video template's sound and captions (docs/spec/template-semantics.md, Sound and
// captions).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { validAudioSynth } from '@gladoffice/audio-core/synth-clip'
import { describe, expect, it } from 'vitest'
import { loadCatalog, soundProblems, validateTemplate } from '../scripts/validate-core.mjs'

const dir = join(import.meta.dirname, '..', 'templates')
const read = (prefix: string) => {
  const file = readdirSync(dir).find((f) => f.startsWith(prefix) && f.endsWith('.json'))!
  return { file, t: JSON.parse(readFileSync(join(dir, file), 'utf8')) }
}

const AUDIO = [
  {
    id: 'music',
    track: 'music',
    src: '',
    piece: 'classical-bach-air',
    name: 'Air',
    start: 0,
    duration: 15000,
    offset: 0,
    volume: 0.6,
    fadeIn: 500,
    fadeOut: 1500,
    loop: true,
  },
  { id: 'whoosh', track: 'sfx', src: 'whoosh', name: 'Whoosh', start: 2000, duration: 600 },
]
const CAPTIONS = {
  cues: [
    { id: 'cue1', start: 0, end: 2500, text: 'First line\nsecond line' },
    { id: 'cue2', start: 2500, end: 4000, text: 'Next' },
  ],
  style: { font: 'Inter', size: 0.05, color: '#ffffff', background: 'plate', position: 'bottom' },
}

const soundErrors = (t: unknown, file: string) =>
  validateTemplate(t, file, loadCatalog()).filter((e: string) => /audio|captions/.test(e))

describe('sound and captions in templates', () => {
  it('the validator accepts sound and captions on video templates only', () => {
    const video = read('mobile-video-')
    expect(soundErrors({ ...video.t, audio: AUDIO, captions: CAPTIONS }, video.file)).toEqual([])
    const poster = read('poster-')
    const errors = soundErrors({ ...poster.t, audio: AUDIO, captions: CAPTIONS }, poster.file)
    expect(errors).toHaveLength(2)
    expect(errors.join('\n')).toMatch(/video categories/)
  })

  it("the validator rejects bytes in a template's audio", () => {
    const cat = loadCatalog()
    for (const src of [
      'data:audio/mpeg;base64,AAAA',
      'asset:music.mp3',
      'asset:music.webp',
      'https://x.test/a.mp3',
    ])
      expect(
        soundProblems({ category: 'video', audio: [{ ...AUDIO[1], src }] }, cat),
        src,
      ).toHaveLength(1)
    // a piece's src is empty
    expect(
      soundProblems(
        { category: 'video', audio: [{ ...AUDIO[0], src: 'data:audio/mpeg;base64,AA' }] },
        cat,
      ),
    ).toHaveLength(1)
  })

  it('the validator knows every built-in sound, the SFX1 ones too', () => {
    const cat = loadCatalog()
    const sfx = (src: string) => ({ ...AUDIO[1], src, name: src })
    expect(soundProblems({ category: 'video', audio: [sfx('rain-loop')] }, cat)).toEqual([])
    expect(soundProblems({ category: 'video', audio: [sfx('thud')] }, cat)).toEqual([])
    expect(soundProblems({ category: 'video', audio: [sfx('rain-loops')] }, cat)).toHaveLength(1)
  })

  it('the validator rejects malformed clips and cues', () => {
    const cat = loadCatalog()
    const bad = (audio: unknown[], captions?: unknown) =>
      soundProblems({ category: 'video', audio, ...(captions ? { captions } : {}) }, cat)
    expect(bad([{ ...AUDIO[1], src: 'not-a-sound' }])).toHaveLength(1)
    expect(bad([{ ...AUDIO[0], piece: 'no-such-piece' }])).toHaveLength(1)
    expect(bad([{ ...AUDIO[1], track: 'drums' }])).toHaveLength(1)
    expect(bad([{ ...AUDIO[1], duration: 0 }])).toHaveLength(1)
    expect(bad([{ ...AUDIO[1], volume: 2 }])).toHaveLength(1)
    expect(bad([AUDIO[1], AUDIO[1]])).toHaveLength(1)
    expect(bad([], { cues: [{ id: 'a', start: 0, end: 100, text: 'x' }] })).toHaveLength(1)
    expect(
      bad([], {
        cues: [
          { id: 'a', start: 0, end: 2000, text: 'x' },
          { id: 'b', start: 1000, end: 3000, text: 'y' },
        ],
      }),
    ).toHaveLength(1)
    expect(bad([], { cues: [], style: { size: 0.5 } })).toHaveLength(1)
    expect(bad(AUDIO, CAPTIONS)).toEqual([])
  })

  it("the validator rejects recorded audio files in a template's audio", () => {
    const cat = loadCatalog()
    for (const ext of ['mp3', 'm4a', 'wav', 'ogg'])
      for (const track of ['music', 'sfx', 'voice']) {
        const clip = { id: 'score', track, src: `asset:video-x.${ext}`, name: 'Score', start: 0, duration: 24000 }
        expect(soundProblems({ category: 'video', audio: [clip] }, cat).join(), `${ext} ${track}`).toMatch(
          /recorded audio/,
        )
      }
  })

  const SYNTH = {
    id: 'tick-1',
    track: 'sfx',
    src: '',
    name: 'Tick',
    start: 1200,
    duration: 40,
    synth: { recipe: 'tick', params: { freq: 3000 }, seed: 7, gainDb: -20, pan: 0.2 },
  }

  it('the validator accepts synthesized effects on the sfx lane only', () => {
    const cat = loadCatalog()
    const check = (...audio: unknown[]) => soundProblems({ category: 'video', audio }, cat)
    expect(check(SYNTH, AUDIO[0])).toEqual([])
    expect(check({ ...SYNTH, track: 'music' })).toHaveLength(1)
    expect(check({ ...SYNTH, src: 'whoosh' })).toHaveLength(1)
    expect(check({ ...SYNTH, piece: 'classical-bach-air' })).toHaveLength(1)
    expect(check({ ...SYNTH, synth: { ...SYNTH.synth, recipe: 'laser' } })).toHaveLength(1)
    expect(check({ ...SYNTH, synth: { ...SYNTH.synth, seed: -1 } })).toHaveLength(1)
    expect(check({ ...SYNTH, synth: { ...SYNTH.synth, gainDb: 20 } })).toHaveLength(1)
    expect(check({ ...SYNTH, synth: { ...SYNTH.synth, pan: 2 } })).toHaveLength(1)
    expect(check({ ...SYNTH, synth: { ...SYNTH.synth, params: [] } })).toHaveLength(1)
  })

  it('the validator takes more than 64 clips', () => {
    const cat = loadCatalog()
    const audio = Array.from({ length: 411 }, (_, i) => ({ ...SYNTH, id: `s${i}`, start: i * 50 }))
    expect(soundProblems({ category: 'video', audio }, cat)).toEqual([])
  })

  it('every synthesized effect of a template is a valid recipe', () => {
    let seen = 0
    const bad: string[] = []
    for (const file of readdirSync(dir).filter((f) => /^(video|mobile-video|story)-.*\.json$/.test(f))) {
      const text = readFileSync(join(dir, file), 'utf8')
      if (!text.includes('"synth"')) continue
      const t = JSON.parse(text) as { audio?: { id: string; synth?: unknown }[] }
      for (const clip of t.audio ?? [])
        if (clip.synth !== undefined) {
          seen++
          if (!validAudioSynth(clip.synth)) bad.push(`${file} ${clip.id}`)
        }
    }
    expect(bad).toEqual([])
    expect(seen).toBeGreaterThan(0)
  })
})
