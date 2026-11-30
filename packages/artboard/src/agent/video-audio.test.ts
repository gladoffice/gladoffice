// SPDX-License-Identifier: Apache-2.0
// A template's library piece is rendered only as far as its clips play (docs/spec/video.md,
// 1, Templates with sound and captions); library music keeps its score (1, Score snapshot).
import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, AudioClip } from '../types'
import { createDocument } from '../utils/factory'
import { scoreDataUrl } from '../media/backgroundMusic'
import { applyDesignOps } from './design-ops'
import { libraryPieceAudio, pieceSeconds, templatePieceAudio } from './video-audio'
import { startStream } from '../video/music-stream'
import { clipSamples } from '../video/preview-audio'
import { videoContext } from './video-host'
import { registerVideoOps } from './video-ops'

/** the music library as it is now: the piece's file, which a test may rewrite */
const library = vi.hoisted(() => ({ text: '' }))
/** the title of each score the synthesizer rendered */
const rendered = vi.hoisted(() => [] as string[])
vi.mock('@gladoffice/music-library/files', () => ({
  LibraryFiles: class {
    catalog = async () => ({ pieces: [{ id: 'p', name: 'Library name', bpm: 96, meter: '4/4' }] })
    // the piece and its catalogue, the main one or a shard's (music-library LibraryFiles.find)
    find = async (id: string) => {
      const catalog = await this.catalog()
      const piece = catalog.pieces.find((p) => p.id === id)
      return piece ? { catalog, piece } : undefined
    }
    piece = async () => library.text
  },
}))
vi.mock('@gladoffice/music-library/view', () => ({
  PreviewPlayer: class {
    async render(
      doc: { meta: { title: string } },
      _progress?: unknown,
      _seconds?: number,
      chunk?: (c: object) => void,
    ) {
      rendered.push(doc.meta.title)
      const left = new Float32Array(88_200).fill(0.25)
      // the render hands its samples on as it goes, a second at a time
      for (const from of [0, 44_100])
        chunk?.({
          from,
          left: left.slice(from, from + 44_100),
          right: left.slice(from, from + 44_100),
          length: 88_200,
          sampleRate: 44_100,
        })
      return { left, right: left.slice(), sampleRate: 44_100 }
    }
    dispose() {}
  },
}))
vi.mock('@gladoffice/music/audio-encode', () => ({
  encodeAudio: async () => new Uint8Array([0xff, 0xfb, 0x90, 0x00]),
}))

const SAMPLE = readFileSync(
  new URL('../../../../fixtures/music/morning-light.gladmusic', import.meta.url),
  'utf8',
)
const titled = (title: string) => SAMPLE.replace(/"title": *"[^"]*"/, `"title": "${title}"`)

const clip = (over: Partial<AudioClip>): AudioClip => ({
  id: 'm',
  track: 'music',
  src: '',
  piece: 'house-14',
  name: 'Voltage Sails',
  start: 0,
  duration: 28_236,
  ...over,
})

it('renders a library piece only as far as the clip plays', () => {
  expect(pieceSeconds([clip({})], 'house-14')).toBe(29)
  // the trim and the rate reach further into the source; the furthest clip counts
  expect(pieceSeconds([clip({ offset: 4000, rate: 1.5 }), clip({ id: 'n' })], 'house-14')).toBe(47)
  // a looped clip repeats the source's end: the whole piece
  expect(pieceSeconds([clip({ loop: true })], 'house-14')).toBeUndefined()
  expect(pieceSeconds([clip({})], 'other')).toBeUndefined()
})

describe('score snapshot', () => {
  const video = (audio?: AudioClip[]): ArtboardDocument => ({
    ...createDocument({ name: 'Clip', width: 1920, height: 1080 }),
    kind: 'video',
    ...(audio ? { audio } : {}),
  })
  /** `doc` with the agent's addAudioClip of piece `p`, its audio read as the app reads it */
  async function addPiece(doc: ArtboardDocument, id: string) {
    const ops = [{ op: 'addAudioClip', piece: 'p', id, duration: 1000 }]
    const read = await videoContext(ops, { signal: new AbortController().signal }, undefined, doc)
    if (read === 'stopped' || 'failure' in read) throw new Error('not read')
    const result = applyDesignOps(doc, ops, read)
    if ('failure' in result) throw new Error(result.failure.error)
    return result.doc.audio!.find((c) => c.id === id)!
  }

  beforeAll(registerVideoOps)
  beforeEach(() => {
    library.text = titled('As released')
    rendered.length = 0
  })

  it('adding library music stores its score in the document', async () => {
    const added = await addPiece(video(), 'a')
    expect(added).toMatchObject({ piece: 'p', name: 'Library name', bpm: 96 })
    // the library's file byte for byte, as a .gladmusic data URL
    expect(added.score).toBe(scoreDataUrl(library.text))
    expect(rendered).toEqual(['As released'])
  })

  it('a document plays its stored score after the library piece changes', async () => {
    const doc = video([clip({ id: 'old', piece: 'p', src: 'data:audio/mpeg;base64,AA==' })])
    doc.audio![0]!.score = scoreDataUrl(titled('As released'))
    library.text = titled('Rewritten')
    // music of the piece added again renders the score the document stores
    const added = await addPiece(doc, 'b')
    expect(rendered).toEqual(['As released'])
    expect(added.score).toBe(doc.audio![0]!.score)
    // a piece gone from the library still renders from its stored score, named by it
    const gone = await libraryPieceAudio('q', undefined, scoreDataUrl(titled('Kept')))
    expect(gone).toMatchObject({ name: 'Kept', score: scoreDataUrl(titled('Kept')) })
    // without a score the library's piece as it is now
    expect((await libraryPieceAudio('p')).score).toBe(scoreDataUrl(titled('Rewritten')))
  })
})

it("a template's piece streams into its clips and renders once", async () => {
  library.text = titled('Streamed')
  rendered.length = 0
  const music = [clip({ id: 'a', piece: 'p' }), clip({ id: 'b', piece: 'p', start: 30_000 })]
  // the preview waits on the piece's stream before its render begins
  const stream = startStream('p')
  const heard: number[] = []
  stream.listen(() => heard.push(stream.ready))
  const render = templatePieceAudio(music)
  const [a, b] = await Promise.all([render('p'), render('p')])
  // one render for both clips of the piece, streamed a second at a time
  expect(rendered).toEqual(['Streamed'])
  expect(a).toBe(b)
  expect(heard.filter((n, i) => n !== heard[i - 1])).toEqual([0, 44_100, 88_200])
  expect(stream.state).toBe('done')
  // the clip's MP3 maps to the samples it was encoded from: no decode in the preview
  const samples = await clipSamples({ src: a.src })
  expect(samples?.channels[0]?.[1000]).toBe(0.25)
  expect(samples?.rate).toBe(44_100)
})
