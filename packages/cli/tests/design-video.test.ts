// SPDX-License-Identifier: Apache-2.0
// Video documents in the CLI (docs/spec/video.md, 6): create, read, apply, check, convert
// to a HyperFrames composition and render a frame at a time.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { PNG } from 'pngjs'
import { writeWav } from '@gladoffice/audio-core/wav'
import {
  createDocument,
  createImage,
  createShape,
  createText,
} from '@gladoffice/artboard/utils/factory'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { createMedia } from '@gladoffice/artboard/media/media'
import { findBrowser } from '../src/formats/diagrams'
import { applyTemplateTo, writeContentTo } from '../src/formats/design-templates'
import { frameAt } from '../src/formats/design-video'
import { serializeDesign } from '../src/formats/design'
import { readGladFile, run, tempDir } from './helpers'

async function apply(file: string, ops: unknown[]) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['design', 'apply', file, '--ops', opsFile, '--json'])
}

async function newVideo(dir: string, extra: string[] = []) {
  const file = join(dir, 'clip.glad')
  const r = await run(['design', 'create', '--kind', 'video', ...extra, '--out', file, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return { file, detail: r.json().detail }
}

describe('gladoffice design: video', () => {
  it('design_create makes a video document from a size preset', async () => {
    const wide = await newVideo(tempDir())
    expect(wide.detail).toMatchObject({ kind: 'video', width: 1920, height: 1080 })
    const tall = await newVideo(tempDir(), ['--blank', '9:16'])
    expect(tall.detail).toMatchObject({ kind: 'video', width: 1080, height: 1920 })
    const bad = await run([
      'design',
      'create',
      '--kind',
      'video',
      '--blank',
      '2:1',
      '--out',
      join(tempDir(), 'x.glad'),
      '--json',
    ])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('16:9')
  })

  it('design read shows scene lengths, element times, motions with absolute starts and audio clips without bytes', async () => {
    const dir = tempDir()
    const { file } = await newVideo(dir)
    const wav = join(dir, 'voice.wav')
    // 1.5 s of silence at 8 kHz
    writeFileSync(wav, writeWav([new Float32Array(12_000)], 8000))
    const r = await apply(file, [
      { op: 'addElement', page: 0, element: { type: 'text', id: 't', text: 'Hi', x: 10, y: 10 } },
      { op: 'addAnimation', id: 't', effect: 'fade', trigger: 'auto', delay: 300 },
      { op: 'setSceneLength', page: 0, length: 3000 },
      { op: 'setElementTime', id: 't', start: 1000 },
      { op: 'addPage' },
      { op: 'addAudioClip', sound: 'whoosh', start: 500, id: 'w' },
      { op: 'addAudioClip', file: wav, start: 3000, id: 'v' },
    ])
    expect(r.code, r.stdout).toBe(0)
    const read = await run(['design', 'read', file, '--json'])
    const video = read.json().detail.video
    expect(video.length).toBe(8000)
    expect(video.scenes[0]).toMatchObject({ page: 0, start: 0, length: 3000 })
    expect(video.scenes[0].elements[0]).toMatchObject({
      id: 't',
      start: 1000,
      end: 3000,
      motions: [{ index: 0, effect: 'fade', trigger: 'auto', start: 1300 }],
    })
    expect(video.audio.sfx).toEqual([
      expect.objectContaining({ id: 'w', sound: 'whoosh', start: 500 }),
    ])
    expect(video.audio.voice).toEqual([
      expect.objectContaining({ id: 'v', name: 'voice', start: 3000, duration: 1500 }),
    ])
    expect(JSON.stringify(read.json())).not.toContain('base64')
    const human = await run(['design', 'read', file])
    expect(human.stdout).toContain('scene 1: from 3s, 5s')
  })

  it('an op with an unknown sound id is rejected with the list', async () => {
    const { file } = await newVideo(tempDir())
    const r = await apply(file, [{ op: 'addAudioClip', sound: 'chimes' }])
    expect(r.code).toBe(1)
    const failure = r.json().detail.failures[0]
    expect(failure).toMatchObject({ index: 0, did_you_mean: 'chime' })
    expect(failure.available).toContain('applause')
    const missing = await apply(file, [{ op: 'addAudioClip', file: join(tempDir(), 'none.mp3') }])
    expect(missing.code).toBe(2)
    expect(missing.json().message).toContain('no audio file')
    // a format the CLI cannot measure needs its duration
    const mp3 = join(tempDir(), 'song.mp3')
    writeFileSync(mp3, new Uint8Array([0xff, 0xfb, 0x90, 0x00]))
    expect((await apply(file, [{ op: 'addAudioClip', file: mp3 }])).json().message).toContain(
      'give duration',
    )
    expect((await apply(file, [{ op: 'addAudioClip', file: mp3, duration: 2000 }])).code).toBe(0)
  })

  it('a time outside the scene is rejected with the allowed range', async () => {
    const { file } = await newVideo(tempDir())
    const r = await apply(file, [
      { op: 'addElement', page: 0, element: { type: 'shape', id: 's' } },
      { op: 'setElementTime', id: 's', start: 6000 },
    ])
    expect(r.code).toBe(1)
    expect(r.json().detail.failures[0]).toMatchObject({ index: 1, valid_range: [0, 4900] })
  })

  it('design check hints at times outside their scene, clips past the end and a long silent video', async () => {
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
    }
    doc.pages[0]!.advanceAfter = 12_000
    doc.pages[0]!.elements = [
      Object.assign(createShape({ x: 0, y: 0 }), { id: 'late', time: { start: 13_000 } }),
    ]
    const file = join(tempDir(), 'v.glad')
    writeFileSync(file, await serializeDesign(doc))
    const silent = (await run(['design', 'check', file, '--json'])).json().detail.issues
    expect(silent).toContainEqual(expect.objectContaining({ code: 'video_time', ids: ['late'] }))
    expect(silent).toContainEqual(expect.objectContaining({ code: 'video_silent', level: 'info' }))
    doc.audio = [{ id: 'a', track: 'sfx', src: 'pop', name: 'Pop', start: 11_000, duration: 2000 }]
    writeFileSync(file, await serializeDesign(doc))
    const loud = (await run(['design', 'check', file, '--json'])).json().detail.issues
    expect(loud).toContainEqual(expect.objectContaining({ code: 'video_audio' }))
    expect(loud).not.toContainEqual(expect.objectContaining({ code: 'video_silent' }))
  })

  it("design check reports a video's motion findings with scene, time and ids", async () => {
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
    }
    const late = {
      effect: 'fade' as const,
      duration: 500,
      delay: 0,
      trigger: 'auto' as const,
      order: 0,
      at: 1000,
    }
    doc.pages = [
      { ...doc.pages[0]!, advanceAfter: 1000, elements: [createShape({ id: 's', x: 0, y: 0 })] },
      {
        ...doc.pages[0]!,
        id: 'p2',
        advanceAfter: 2000,
        transition: { effect: 'fade', duration: 400 },
        elements: [createText({ id: 'cta', text: 'Book now', x: 100, y: 100, animations: [late] })],
      },
    ]
    const file = join(tempDir(), 'motion.glad')
    writeFileSync(file, await serializeDesign(doc))
    const detail = (await run(['design', 'check', file, '--json'])).json().detail
    expect(detail.issues).toContainEqual(
      expect.objectContaining({
        code: 'motion_crossfade',
        level: 'warning',
        path: 'page 1',
        message: expect.stringContaining('motion fail at 1.00 s'),
      }),
    )
    expect(detail.issues).toContainEqual(
      expect.objectContaining({ code: 'motion_end_hold', path: 'page 1' }),
    )
    expect(detail.motion).toMatchObject({ scenes: 2, seams: ['fade'], endHold: 500 })
  })

  it('the media clip ops run in the CLI and check warns of a clip past its source', async () => {
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
    }
    doc.pages[0]!.advanceAfter = 8000
    doc.pages[0]!.elements = [
      {
        ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
        id: 'v',
        duration: 4000,
      },
    ]
    const file = join(tempDir(), 'v.glad')
    writeFileSync(file, await serializeDesign(doc))
    const before = (await run(['design', 'check', file, '--json'])).json().detail.issues
    expect(before).toContainEqual(expect.objectContaining({ code: 'video_clip', ids: ['v'] }))
    const r = await apply(file, [
      { op: 'setMediaClip', id: 'v', rate: 0.5, offset: 1000 },
      { op: 'splitElement', id: 'v', at: 3000, newId: 'w' },
    ])
    expect(r.code, r.stdout).toBe(0)
    const read = (await run(['design', 'read', file, '--json'])).json().detail
    const els = read.video.scenes[0].elements
    expect(els.find((e: { id: string }) => e.id === 'w')).toMatchObject({
      start: 3000,
      source: 4000,
      clip: { offset: 2500, rate: 0.5 },
    })
    // 0.5x from 2.5 s: the second part's source lasts 3 s of the scene, it shows 5 s
    const after = (await run(['design', 'check', file, '--json'])).json().detail.issues
    expect(
      after
        .filter((i: { code: string }) => i.code === 'video_clip')
        .map((i: { ids: string[] }) => i.ids),
    ).toEqual([['w']])
  })

  it('cursorPath moves a pointer picture through its stops in the CLI', async () => {
    const dir = tempDir()
    const { file } = await newVideo(dir)
    const r = await apply(file, [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'cur', x: 0, y: 0, width: 32, height: 43 },
      },
      {
        op: 'cursorPath',
        id: 'cur',
        stops: [
          { x: 1600, y: 900, at: 1000 },
          { x: 809, y: 587, click: true },
          { x: 1146, y: 863, click: true },
        ],
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(JSON.stringify(r.json())).toContain('"clicks":[')
    const read = (await run(['design', 'read', file, '--json'])).json().detail
    const cur = read.video.scenes[0].elements.find((e: { id: string }) => e.id === 'cur')
    expect(cur.motions.map((m: { effect: string; start: number }) => [m.effect, m.start])).toEqual([
      ['keyframes', 1000],
      ['keyframes', 1000],
    ])
  })

  it('the CLI sets captions from a subtitle file and checks them', async () => {
    const dir = tempDir()
    const { file } = await newVideo(dir)
    const srt = join(dir, 'subs.srt')
    writeFileSync(
      srt,
      '\uFEFF1\r\n00:00:01,000 --> 00:00:02,000\r\n<i>Hello</i>\r\n\r\n' +
        '2\r\n00:00:04,000 --> 00:00:06,000\r\nPast the end\r\n',
    )
    const r = await apply(file, [
      { op: 'setSceneLength', page: 0, length: 5000 },
      { op: 'setCaptions', file: srt },
      {
        op: 'addCaption',
        start: 2000,
        end: 2200,
        text: 'Far too many words for a fifth of a second',
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const read = (await run(['design', 'read', file, '--json'])).json().detail.video
    expect(
      read.captions.cues.map((c: { start: number; text: string }) => [c.start, c.text]),
    ).toEqual([
      [1000, 'Hello'],
      [2000, 'Far too many words for a fifth of a second'],
      [4000, 'Past the end'],
    ])
    const issues = (await run(['design', 'check', file, '--json'])).json().detail.issues
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'video_caption', level: 'warning' }),
    )
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'video_caption_fast', level: 'info' }),
    )
    const missing = await apply(file, [{ op: 'setCaptions', file: join(dir, 'none.vtt') }])
    expect(missing.code).toBe(2)
    expect(missing.json().message).toContain('no subtitle file')
  })

  it("the CLI renders a video template's library music into the file", async () => {
    const dir = tempDir()
    const template = {
      id: 'reel',
      name: 'Reel',
      category: 'mobile-video',
      tags: ['video'],
      width: 1080,
      height: 1920,
      palette: ['#000000'],
      pages: [
        {
          id: 'p',
          background: '#000000',
          elements: [createText({ text: 'Good morning', x: 10, y: 10, time: { start: 500 } })],
        },
      ],
      audio: [
        {
          id: 'm',
          track: 'music',
          src: '',
          piece: 'game-jingles-08',
          name: 'Jingle',
          start: 0,
          duration: 4000,
        },
        {
          id: 'n',
          track: 'music',
          src: '',
          piece: 'no-such-piece',
          name: 'None',
          start: 0,
          duration: 1000,
        },
        { id: 's', track: 'sfx', src: 'whoosh', name: 'Whoosh', start: 500, duration: 600 },
      ],
      captions: { cues: [{ id: 'c', start: 0, end: 2000, text: 'Good morning' }] },
    }
    const file = join(dir, 'reel.json')
    writeFileSync(file, JSON.stringify(template))
    const out = join(dir, 'reel.glad')
    const r = await run(['design', 'create', '--template', file, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    // a piece that cannot be rendered is left out and named
    expect(r.json().detail.musicLeftOut).toEqual(['no-such-piece'])
    expect(r.json().warnings.map((w: { code: string }) => w.code)).toContain('music_missing')
    const doc = (await readGladFile(out)) as ArtboardDocument
    expect(doc.kind).toBe('video')
    const [sfx, jingle] = [...doc.audio!].sort((a, b) => a.track.localeCompare(b.track)).reverse()
    expect(sfx).toMatchObject({ src: 'whoosh', start: 500 })
    expect(jingle).toMatchObject({
      track: 'music',
      piece: 'game-jingles-08',
      start: 0,
      duration: 4000,
      // the piece's tempo from the catalogue: the beat grid (docs/spec/video.md, 3)
      bpm: 160,
      beatsPerBar: 3,
    })
    expect(jingle!.src).toMatch(/^data:audio\/mpeg;base64,/)
    // the template names the piece by its id; the document made from it stores the score
    expect(template.audio[0]).not.toHaveProperty('score')
    expect(jingle!.score).toBe(
      `data:application/vnd.gladoffice.music+json;base64,${readFileSync(
        join(import.meta.dirname, '../../music-library/library/pieces/game-jingles-08.gladmusic'),
      ).toString('base64')}`,
    )
    expect(doc.captions?.cues.map((c) => c.text)).toEqual(['Good morning'])
    expect(doc.pages[0]!.elements[0]!.time).toEqual({ start: 500 })
    // apply-template on an empty video renders it too
    const { file: video } = await newVideo(dir, ['--blank', '9:16'])
    const applied = await run(['design', 'apply-template', video, '--template', file, '--json'])
    expect(applied.code, applied.stdout).toBe(0)
    const taken = (await readGladFile(video)) as ArtboardDocument
    expect(taken.audio?.find((c) => c.piece === 'game-jingles-08')?.src).toMatch(
      /^data:audio\/mpeg/,
    )
  }, 120_000)

  it("the CLI's addAudioClip and template music store the score", async () => {
    const libraryText = readFileSync(
      join(import.meta.dirname, '../../music-library/library/pieces/game-jingles-08.gladmusic'),
      'utf8',
    )
    const asUrl = (text: string) =>
      `data:application/vnd.gladoffice.music+json;base64,${Buffer.from(text).toString('base64')}`
    const { file } = await newVideo(tempDir())
    const r = await apply(file, [
      { op: 'addAudioClip', piece: 'game-jingles-08', id: 'a', duration: 2000 },
      { op: 'addAudioClip', piece: 'game-jingles-08', id: 'b', start: 2000, duration: 2000 },
    ])
    expect(r.code, r.stdout).toBe(0)
    // two clips of one piece share one stored score: one media file, named by its bytes
    const entries = unzipSync(new Uint8Array(readFileSync(file)))
    const scores = Object.keys(entries).filter((n) => n.endsWith('.gladmusic'))
    expect(scores).toHaveLength(1)
    expect(strFromU8(entries[scores[0]!]!)).toBe(libraryText)
    const json = JSON.parse(strFromU8(entries['document.json']!))
    expect(json.audio.map((c: { score?: string }) => c.score)).toEqual([scores[0], scores[0]])
    const doc = (await readGladFile(file)) as ArtboardDocument
    expect(doc.audio!.map((c) => [c.piece, c.score])).toEqual([
      ['game-jingles-08', asUrl(libraryText)],
      ['game-jingles-08', asUrl(libraryText)],
    ])
    // a piece the document already stores renders its stored score, whatever the library holds
    const older = libraryText.replace(/"title": *"[^"]*"/, '"title": "The jingle as it was"')
    expect(older).not.toBe(libraryText)
    doc.audio = doc.audio!.map((c) => ({ ...c, score: asUrl(older) }))
    writeFileSync(file, await serializeDesign(doc))
    const again = await apply(file, [
      { op: 'addAudioClip', piece: 'game-jingles-08', id: 'c', start: 4000, duration: 1000 },
    ])
    expect(again.code, again.stdout).toBe(0)
    const added = ((await readGladFile(file)) as ArtboardDocument).audio!.find((c) => c.id === 'c')
    expect(added).toMatchObject({ name: 'The jingle as it was', score: asUrl(older) })
  }, 120_000)

  it("apply-template puts a template's sound file into the video with its bytes", async () => {
    const dir = tempDir()
    // a template file beside its library's assets/img/, as in the template package
    mkdirSync(join(dir, 'templates'))
    mkdirSync(join(dir, 'assets', 'img'), { recursive: true })
    const mp3 = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0x64])
    writeFileSync(join(dir, 'assets', 'img', 'reel.mp3'), mp3)
    const clip = { track: 'music', name: 'Score', start: 0, duration: 4000 }
    const template = {
      id: 'reel',
      name: 'Reel',
      category: 'mobile-video',
      tags: ['video'],
      width: 1080,
      height: 1920,
      palette: ['#000000'],
      pages: [
        {
          id: 'p',
          background: '#000000',
          elements: [createText({ text: 'Good morning', x: 10, y: 10 })],
        },
      ],
      audio: [
        { ...clip, id: 'score', src: 'asset:reel.mp3' },
        { ...clip, id: 'lost', src: 'asset:gone.mp3' },
      ],
    }
    const file = join(dir, 'templates', 'reel.json')
    writeFileSync(file, JSON.stringify(template))
    const { file: video } = await newVideo(dir, ['--blank', '9:16'])
    const applied = await run(['design', 'apply-template', video, '--template', file, '--json'])
    expect(applied.code, applied.stdout).toBe(0)
    // a file that is not there is left out and named
    expect(applied.json().detail.musicLeftOut).toEqual(['gone.mp3'])
    const taken = (await readGladFile(video)) as ArtboardDocument
    expect(taken.audio).toHaveLength(1)
    expect(taken.audio![0]).toMatchObject({
      ...clip,
      src: `data:audio/mpeg;base64,${mp3.toString('base64')}`,
    })
    // design create --template takes it the same way
    const out = join(dir, 'new.glad')
    const made = await run(['design', 'create', '--template', file, '--out', out, '--json'])
    expect(made.code, made.stdout).toBe(0)
    const doc = (await readGladFile(out)) as ArtboardDocument
    expect(doc.audio?.map((c) => c.src.slice(0, 15))).toEqual(['data:audio/mpeg'])
  })

  it('a design takes a video template and a video a design template', () => {
    const doc = createDocument({ width: 1080, height: 1920 })
    doc.pages[0]!.elements = [createText({ text: 'Spring sale', x: 10, y: 10 })]
    const template = {
      id: 'story',
      name: 'Story',
      category: 'social-story',
      width: 1080,
      height: 1920,
      pages: [{ ...doc.pages[0]!, elements: [createText({ text: 'Title', x: 10, y: 10 })] }],
      assetDir: '',
    }
    const result = writeContentTo(
      doc,
      { pages: [{ title: 'Spring sale' }] },
      template as unknown as Parameters<typeof writeContentTo>[2],
    )
    expect(result.doc.pages.length).toBeGreaterThan(0)
  })

  it('apply-template takes a template whole into a video with content', () => {
    const doc = createDocument({ width: 1080, height: 1920 })
    doc.kind = 'video'
    doc.pages[0]!.elements = [createText({ text: 'My own reel', x: 10, y: 10 })]
    const template = {
      id: 'story',
      name: 'Story',
      category: 'social-story',
      width: 1080,
      height: 1920,
      pages: [{ ...doc.pages[0]!, elements: [createText({ text: 'Title', x: 10, y: 10 })] }],
      assetDir: '',
    }
    const result = applyTemplateTo(
      doc,
      template as unknown as Parameters<typeof applyTemplateTo>[1],
      false,
    )
    expect(result.detail).toMatchObject({ keptContent: false })
    expect(result.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
      'Title',
    ])
  })

  it('render --time picks the scene on the video clock', () => {
    const doc: ArtboardDocument = { ...createDocument({ width: 100, height: 100 }), kind: 'video' }
    doc.pages[0]!.advanceAfter = 2000
    doc.pages.push({ ...doc.pages[0]!, id: 'b', advanceAfter: 3000 })
    expect(frameAt(doc, 2500)).toEqual({ index: 1, local: 500 })
    expect(frameAt(doc, 500, 1)).toEqual({ index: 1, local: 500 })
    expect(() => frameAt(doc, 5000)).toThrow('0-4999')
    expect(frameAt({ ...doc, kind: 'design' }, 2500)).toEqual({ index: 0, local: 2500 })
  })

  it.skipIf(!findBrowser())(
    'the CLI writes a HyperFrames composition and a frame at a time',
    async () => {
      const dir = tempDir()
      const doc: ArtboardDocument = {
        ...createDocument({ width: 200, height: 100 }),
        kind: 'video',
      }
      const scene = doc.pages[0]!
      scene.advanceAfter = 2000
      scene.background = '#ffffff'
      scene.elements = [
        Object.assign(createShape({ x: 0, y: 0, width: 200, height: 100, fill: '#ff0000' }), {
          id: 'red',
          time: { start: 1000 },
        }),
      ]
      const file = join(dir, 'clip.glad')
      writeFileSync(file, await serializeDesign(doc))
      const zip = join(dir, 'clip.zip')
      const converted = await run(['convert', file, '--to', 'zip', '--out', zip, '--json'])
      expect(converted.code, converted.stdout).toBe(0)
      const html = strFromU8(unzipSync(new Uint8Array(readFileSync(zip)))['index.html']!)
      expect(html).toContain('data-composition-id')
      expect(html).not.toMatch(/<script/i)
      const pixel = async (time: number) => {
        const r = await run([
          'render',
          file,
          '--out',
          join(dir, 'frames'),
          '--time',
          String(time),
          '--json',
        ])
        expect(r.code, r.stdout).toBe(0)
        const shot = r.json().detail.files[0]
        expect(shot.path).toContain(`-t${time}.png`)
        const png = PNG.sync.read(readFileSync(shot.path))
        const at = (50 * png.width + 100) * 4
        return [png.data[at], png.data[at + 1]]
      }
      // the red box shows from 1 s on
      expect(await pixel(500)).toEqual([255, 255])
      expect(await pixel(1500)).toEqual([255, 0])
    },
    120_000,
  )

  it.skipIf(!findBrowser())(
    'render --time draws the caption showing at that moment',
    async () => {
      const dir = tempDir()
      const doc: ArtboardDocument = {
        ...createDocument({ width: 400, height: 200 }),
        kind: 'video',
        captions: {
          cues: [{ id: 'c1', start: 1200, end: 2000, text: 'Hello' }],
          style: { size: 0.12 },
        },
      }
      doc.pages[0]!.advanceAfter = 1000
      doc.pages[0]!.background = '#ffffff'
      doc.pages.push({ ...doc.pages[0]!, id: 'b', advanceAfter: 2000 })
      const file = join(dir, 'captioned.glad')
      writeFileSync(file, await serializeDesign(doc))
      const plate = async (time: number, page?: number) => {
        const r = await run([
          'render',
          file,
          '--out',
          join(dir, 'frames'),
          '--time',
          String(time),
          ...(page === undefined ? [] : ['--page', String(page)]),
          '--json',
        ])
        expect(r.code, r.stdout).toBe(0)
        const png = PNG.sync.read(readFileSync(r.json().detail.files[0].path))
        // inside the plate's bottom padding, below the text, at the centre
        return png.data[(188 * png.width + 200) * 4]! < 128
      }
      expect(await plate(500)).toBe(false)
      expect(await plate(1500)).toBe(true)
      // on the second scene's clock: 500 ms into it is 1500 ms into the video
      expect(await plate(500, 1)).toBe(true)
    },
    120_000,
  )

  // docs/spec/video.md, 11, Slots
  it('a video file path in src is embedded and fills a slot as a video', async () => {
    const dir = tempDir()
    const doc: ArtboardDocument = {
      ...createDocument({ width: 1920, height: 1080 }),
      kind: 'video',
    }
    doc.pages[0]!.elements = [createImage({ id: 'slot', slot: 'video', name: 'Product clip' })]
    const file = join(dir, 'slot.glad')
    writeFileSync(file, await serializeDesign(doc))
    const read = await run(['design', 'read', file])
    expect(read.stdout).toContain('(empty video slot)')
    writeFileSync(join(dir, 'clip.mp4'), new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]))
    const r = await apply(file, [
      { op: 'updateElement', id: 'slot', set: { src: join(dir, 'clip.mp4') } },
    ])
    expect(r.code, r.stdout).toBe(0)
    const back = (await readGladFile(file)).pages[0].elements[0]
    expect(back).toMatchObject({ id: 'slot', type: 'media', kind: 'video', fit: 'cover' })
    expect(back.src).toMatch(/^data:video\/mp4;base64,/)
  })
})
