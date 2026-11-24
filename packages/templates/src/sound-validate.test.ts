// SPDX-License-Identifier: MIT
// A video template's sound and captions (docs/spec/template-semantics.md, Sound and
// captions).
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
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

  // a template's own pre-mixed sound, a file beside its pictures (Sound file)
  const SCORE = {
    id: 'score',
    track: 'music',
    src: 'asset:video-x.mp3',
    name: 'Score',
    start: 0,
    duration: 24000,
  }
  /** the catalogue with `files` as its pictures folder */
  const withFiles = (files: Record<string, Uint8Array>) => {
    const dir = mkdtempSync(join(tmpdir(), 'sound-file-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const map = new Map()
    for (const [name, bytes] of Object.entries(files)) {
      writeFileSync(join(dir, name), bytes)
      map.set(name, { bytes: bytes.length, path: join(dir, name) })
    }
    const cat = loadCatalog()
    return { ...cat, ASSETS: { ...cat.ASSETS, files: map } }
  }
  const MP3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0x64])

  it('the validator accepts one sound file on the music lane', () => {
    const cat = withFiles({ 'video-x.mp3': MP3 })
    expect(soundProblems({ category: 'video', audio: [SCORE] }, cat)).toEqual([])
    // beside built-in sounds, and with an MPEG frame and no ID3 tag
    const bare = withFiles({ 'video-x.mp3': MP3.slice(10) })
    expect(soundProblems({ category: 'video', audio: [SCORE, AUDIO[1]] }, bare)).toEqual([])
  })

  it('the validator rejects a missing, misnamed, second or oversized sound file', () => {
    const cat = withFiles({ 'video-x.mp3': MP3, 'video-y.mp3': MP3, 'fake.mp3': MP3.slice(4) })
    const bad = (...audio: unknown[]) => soundProblems({ category: 'video', audio }, cat)
    expect(bad({ ...SCORE, src: 'asset:gone.mp3' }).join()).toMatch(/gone\.mp3/)
    expect(bad({ ...SCORE, src: 'asset:Video X.mp3' })).toHaveLength(1)
    expect(bad({ ...SCORE, src: 'asset:fake.mp3' }).join()).toMatch(/MP3/)
    expect(bad({ ...SCORE, track: 'sfx' })).toHaveLength(1)
    expect(bad({ ...SCORE, piece: 'classical-bach-air' })).toHaveLength(1)
    expect(bad(SCORE, { ...SCORE, id: 'two', src: 'asset:video-y.mp3' }).join()).toMatch(
      /one sound file/,
    )
    const big = withFiles({ 'video-x.mp3': new Uint8Array(1_500_001).fill(0xff) })
    expect(soundProblems({ category: 'video', audio: [SCORE] }, big).join()).toMatch(
      /1500001 bytes/,
    )
  })
})
