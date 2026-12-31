// SPDX-License-Identifier: Apache-2.0
// The video ops and the video read of the design catalog (docs/spec/video.md, 6).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { ui } from '../components/uiState.svelte'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, ElementAnimation } from '../types'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import { createMedia } from '../media/media'
import { autoSteps } from '../video/retime'
import { applyDesignOps, describeDesign, designOpCatalogBody } from './design-ops'
import { createArtboardAgentSurface, type ArtboardSurfaceOptions } from './surface'
import { artboardGuideTopics } from './tools'
import { checkDesign } from './validate'
import { registerVideoOps } from './video-ops'

const fx = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

const MP3 = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA'

/** a two-scene video: a titled scene of 4 s with two steps, a scene of 5 s, a music clip */
function video(): ArtboardDocument {
  const doc: ArtboardDocument = {
    ...createDocument({ name: 'Clip', width: 1920, height: 1080 }),
    kind: 'video',
  }
  const one = doc.pages[0]!
  one.advanceAfter = 4000
  one.transition = { effect: 'fade', duration: 500 }
  one.transitionSound = 'whoosh'
  one.elements = [
    Object.assign(createText({ text: 'Hello', x: 100, y: 100 }), {
      id: 'title',
      time: { start: 1000, end: 3000 },
      animation: fx({ delay: 200, sound: 'pop' }),
    }),
    Object.assign(createShape({ x: 400, y: 400 }), {
      id: 'box',
      animations: [
        fx({ delay: 500, order: 1 }),
        fx({ effect: 'pulse', trigger: 'loop', order: 0 }),
      ],
    }),
  ]
  doc.pages.push({ ...createPage(), id: 'two', elements: [] })
  doc.audio = [
    {
      id: 'm1',
      track: 'music',
      src: MP3,
      name: 'Morning',
      start: 0,
      duration: 9000,
      piece: 'p-1',
      volume: 0.5,
    },
  ]
  return doc
}

const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}

beforeAll(() => registerVideoOps())

describe('video ops', () => {
  beforeEach(() => {
    ui.dialog = null
    ui.exportPreset = null
  })

  it('the video ops change the document through undoable operations', async () => {
    editor.loadDoc(video())
    const before = editor.doc
    const agent = createArtboardAgentSurface({
      piece: async (id) => ({ src: MP3, name: `Piece ${id}`, duration: 20_000 }),
    })
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [
      { op: 'setSceneLength', page: 1, length: 6000 },
      { op: 'setElementTime', id: 'box', start: 500, end: 3500 },
      { op: 'retimeAnimation', id: 'title', index: 0, start: 1800, duration: 700 },
      { op: 'addAudioClip', sound: 'chime', start: 1000, id: 's1' },
      {
        op: 'addAudioClip',
        piece: 'calm-sea',
        loop: true,
        start: 2000,
        id: 'm2',
        volume: 0.4,
        duck: false,
      },
      { op: 'setAudioClip', id: 'm1', start: 500, fadeOut: 1000 },
      { op: 'removeAudioClip', id: 's1' },
      { op: 'addPage', after: 1 },
    ]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    value(await agent.endRun({ runId: 'r' }))
    const doc = editor.doc
    expect(doc.pages[1]!.advanceAfter).toBe(6000)
    expect(doc.pages[0]!.elements[1]!.time).toEqual({ start: 500, end: 3500 })
    const steps = autoSteps(doc.pages[0]!)
    expect(steps.find((s) => s.id === 'title')).toMatchObject({ start: 1800 })
    expect(steps.find((s) => s.id === 'title')!.a.duration).toBe(700)
    // the box's step kept its start (700 ms on the chain after its element's 500), now its at
    expect(steps.find((s) => s.id === 'box')).toMatchObject({ start: 1200 })
    expect(steps.find((s) => s.id === 'box')!.a.at).toBe(1200)
    expect(doc.audio!.map((c) => c.id)).toEqual(['m1', 'm2'])
    expect(doc.audio![0]).toMatchObject({ start: 500, fadeOut: 1000 })
    expect(doc.audio![1]).toMatchObject({
      track: 'music',
      name: 'Piece calm-sea',
      piece: 'calm-sea',
      start: 2000,
      loop: true,
      volume: 0.4,
      duck: false,
      // a loop fills the video from its start (4 + 6 s when it was added), and follows the
      // scene addPage adds after it, op by op as in the editor
      duration: 13000,
    })
    expect(doc.pages).toHaveLength(3)
    // one batch is one undo step
    expect(value(await agent.undoRun({ runId: 'r' }))).toBe('undone')
    expect(editor.doc).toBe(before)
    agent.dispose()
  })

  it('a library piece is rendered by the renderer the surface was made with', async () => {
    editor.loadDoc(video())
    const options: ArtboardSurfaceOptions = {
      piece: async (id) => ({ src: MP3, name: `Piece ${id}`, duration: 20_000 }),
    }
    const agent = createArtboardAgentSurface(options)
    // a renderer swapped in after construction is not used
    options.piece = async () => {
      throw new Error('renderer B')
    }
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [{ op: 'addAudioClip', piece: 'calm-sea', start: 0, id: 'm2' }]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    expect(editor.doc.audio!.find((c) => c.id === 'm2')).toMatchObject({
      name: 'Piece calm-sea',
      piece: 'calm-sea',
    })
    value(await agent.endRun({ runId: 'r' }))
    agent.dispose()
  })

  it('setAudioClip duck false turns ducking off and duck null returns to the default', () => {
    const off = applyDesignOps(video(), [{ op: 'setAudioClip', id: 'm1', duck: false }])
    if ('failure' in off) throw new Error(off.failure.error)
    expect(off.doc.audio![0]!.duck).toBe(false)
    const reset = applyDesignOps(off.doc, [{ op: 'setAudioClip', id: 'm1', duck: null }])
    if ('failure' in reset) throw new Error(reset.failure.error)
    expect(reset.doc.audio![0]).not.toHaveProperty('duck')

    const doc = video()
    doc.audio![0]!.track = 'voice'
    for (const op of [
      { op: 'setAudioClip', id: 'm1', duck: false },
      { op: 'addAudioClip', sound: 'chime', duck: false },
    ]) {
      expect(applyDesignOps(doc, [op])).toMatchObject({
        failure: { error: expect.stringContaining('only a music clip ducks') },
      })
    }
    expect(applyDesignOps(doc, [{ op: 'setAudioClip', id: 'm1', duck: null }])).toHaveProperty(
      'doc',
    )
    for (const lane of ['music', 'sfx']) {
      const added = applyDesignOps(doc, [{ op: 'addAudioClip', sound: 'chime', lane, duck: null }])
      if ('failure' in added) throw new Error(added.failure.error)
      const clip = added.doc.audio!.at(-1)!
      expect(clip.track).toBe(lane)
      expect(clip).not.toHaveProperty('duck')
    }
  })

  it('design read shows duck false and a custom duck, and says nothing of the default', () => {
    const doc = video()
    const bed = doc.audio![0]!
    const custom = { amount: 7, attack: 50, release: 200 }
    doc.audio!.push({ ...bed, id: 'off', duck: false }, { ...bed, id: 'custom', duck: custom })
    const { audio } = describeDesign(doc).video as {
      audio: { music: { id: string; duck?: unknown }[] }
    }
    expect(audio.music.find((c) => c.id === 'm1')).not.toHaveProperty('duck')
    expect(audio.music.find((c) => c.id === 'off')).toHaveProperty('duck', false)
    expect(audio.music.find((c) => c.id === 'custom')).toHaveProperty('duck', custom)
  })

  it('design read shows scene lengths, element times, motions with absolute starts and audio clips without bytes', () => {
    const read = describeDesign(video())
    const text = JSON.stringify(read)
    expect(text).not.toContain('base64')
    expect(read.video).toEqual({
      length: 9000,
      scenes: [
        {
          page: 0,
          id: expect.any(String),
          start: 0,
          length: 4000,
          transition: { effect: 'fade', duration: 500 },
          transitionSound: 'whoosh',
          elements: [
            {
              id: 'box',
              type: 'shape',
              start: 0,
              end: 4000,
              motions: [
                { index: 0, effect: 'fade', trigger: 'auto', start: 700, duration: 400 },
                { index: 1, effect: 'pulse', trigger: 'loop', start: 1600, until: 4000 },
              ],
            },
            {
              id: 'title',
              type: 'text',
              start: 1000,
              end: 3000,
              motions: [
                {
                  index: 0,
                  effect: 'fade',
                  trigger: 'auto',
                  start: 1200,
                  duration: 400,
                  sound: 'pop',
                },
              ],
            },
          ],
        },
        { page: 1, id: 'two', start: 4000, length: 5000, elements: [] },
      ],
      audio: {
        music: [
          {
            id: 'm1',
            lane: 'music',
            name: 'Morning',
            start: 0,
            duration: 9000,
            volume: 0.5,
            piece: 'p-1',
          },
        ],
        sfx: [],
        voice: [],
      },
    })
    // one page narrows the scenes, the length and the audio stay
    const one = describeDesign(video(), 1).video as { scenes: unknown[]; length: number }
    expect(one.scenes).toHaveLength(1)
    expect(one.length).toBe(9000)
    // a synthesized clip shows its sound
    const synth = { recipe: 'tick' as const, seed: 2, gainDb: -6 }
    const withSynth = {
      ...video(),
      audio: [
        { id: 't', track: 'sfx' as const, src: '', name: 'Tick', start: 0, duration: 40, synth },
      ],
    }
    expect((describeDesign(withSynth).video as { audio: { sfx: unknown[] } }).audio.sfx).toEqual([
      { id: 't', lane: 'sfx', name: 'Tick', start: 0, duration: 40, synth },
    ])
    // a design shows no timeline
    expect(describeDesign(createDocument({ width: 100, height: 100 })).video).toBeUndefined()
  })

  it('a loop sound added by an op is a looped clip to the end of the video', () => {
    const result = applyDesignOps(video(), [{ op: 'addAudioClip', sound: 'rain-loop', id: 'r' }])
    if (!('doc' in result)) throw new Error('refused')
    expect(result.doc.audio!.find((c) => c.id === 'r')).toMatchObject({
      src: 'rain-loop',
      loop: true,
      duration: 9000,
    })
  })

  it('an op with an unknown sound id is rejected with the nearest one', () => {
    const result = applyDesignOps(video(), [{ op: 'addAudioClip', sound: 'chimes' }])
    expect(result).toMatchObject({
      failure: {
        index: 0,
        reason: 'target_not_found',
        error: 'unknown sound "chimes"',
        did_you_mean: 'chime',
      },
    })
    // never the list of ids: the library holds too many (sound-effects.md, Agents)
    if (!('failure' in result)) throw new Error('accepted')
    expect(result.failure.available).toBeUndefined()
    // a piece or a file the host did not read
    expect(applyDesignOps(video(), [{ op: 'addAudioClip', piece: 'nope' }])).toMatchObject({
      failure: { reason: 'target_not_found' },
    })
    expect(applyDesignOps(video(), [{ op: 'removeAudioClip', id: 'm9' }])).toMatchObject({
      failure: { available: ['m1'] },
    })
  })

  it('a time outside the scene is rejected with the allowed range', () => {
    const cases: [unknown, [number, number]][] = [
      [{ op: 'setElementTime', id: 'title', start: 3950 }, [0, 3900]],
      [{ op: 'setElementTime', id: 'title', start: 1000, end: 4500 }, [1100, 4000]],
      [{ op: 'setSceneLength', page: 0, length: 200 }, [500, 600_000]],
      [{ op: 'retimeAnimation', id: 'title', index: 0, start: 500 }, [1000, 4000]],
      [{ op: 'addAudioClip', sound: 'pop', start: 9000 }, [0, 8999]],
      [{ op: 'addAudioClip', sound: 'pop', duration: 5000 }, [100, 150]],
    ]
    for (const [op, range] of cases)
      expect(applyDesignOps(video(), [op]), JSON.stringify(op)).toMatchObject({
        failure: { reason: 'out_of_range', valid_range: range },
      })
    // the whole video stays within 30 minutes
    const long = video()
    long.pages[1]!.advanceAfter = 600_000
    long.pages.push(
      { ...createPage(), advanceAfter: 600_000 },
      { ...createPage(), advanceAfter: 595_000 },
    )
    expect(applyDesignOps(long, [{ op: 'setSceneLength', page: 0, length: 9000 }])).toMatchObject({
      failure: { valid_range: [500, 5000] },
    })
    // a loop is no step to retime
    expect(
      applyDesignOps(video(), [{ op: 'retimeAnimation', id: 'box', index: 1, start: 0 }]),
    ).toMatchObject({ failure: { error: expect.stringContaining('loop step') } })
  })

  it('setSceneLength with clip ends the scene where the clip stops playing', () => {
    const doc = video()
    doc.pages[1]!.advanceAfter = 4600
    const clip = {
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
      id: 'shot',
      duration: 10_000,
      clip: { offset: 1000, rate: 2 },
      time: { start: 300, end: 4600 },
    }
    doc.pages[1]!.elements = [clip]
    const out = applyDesignOps(doc, [{ op: 'setSceneLength', page: 1, clip: 'shot' }])
    if ('failure' in out) throw new Error(out.failure.error)
    // (10 000 − 1 000) / 2 after its start at 300 ms
    expect(out.doc.pages[1]!.advanceAfter).toBe(4800)
    expect(out.doc.pages[1]!.elements[0]!.time).toEqual({ start: 300, end: 4800 })
    const refusals: [unknown, string][] = [
      [{ op: 'setSceneLength', page: 1 }, 'length or clip'],
      [{ op: 'setSceneLength', page: 1, length: 3000, clip: 'shot' }, 'length or clip'],
      [{ op: 'setSceneLength', page: 0, clip: 'shot' }, 'not on this scene'],
      [{ op: 'setSceneLength', page: 0, clip: 'title' }, 'no video or audio'],
    ]
    for (const [op, error] of refusals)
      expect(applyDesignOps(doc, [op]), JSON.stringify(op)).toMatchObject({
        failure: { error: expect.stringContaining(error) },
      })
    clip.loop = true
    expect(applyDesignOps(doc, [{ op: 'setSceneLength', page: 1, clip: 'shot' }])).toMatchObject({
      failure: { error: expect.stringContaining('loops') },
    })
  })

  it('setElementTime over the whole scene removes the time; other kinds refuse the video ops', () => {
    const result = applyDesignOps(video(), [{ op: 'setElementTime', id: 'title' }])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.doc.pages[0]!.elements[0]!.time).toBeUndefined()
    const design = createDocument({ width: 100, height: 100 })
    expect(applyDesignOps(design, [{ op: 'setSceneLength', page: 0, length: 1000 }])).toMatchObject(
      {
        failure: { error: expect.stringContaining('video document only') },
      },
    )
  })

  it('a piece added by the AI keeps its tempo and design read shows the beat grid', () => {
    const result = applyDesignOps(
      { ...video(), audio: [] },
      [{ op: 'addAudioClip', piece: 'house-03', start: 1000, offset: 250 }],
      {
        audio: new Map([
          [
            'piece:house-03',
            { src: MP3, name: 'Copper', duration: 20_000, bpm: 120, beatsPerBar: 4 },
          ],
        ]),
      },
    )
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.doc.audio![0]).toMatchObject({ piece: 'house-03', bpm: 120, beatsPerBar: 4 })
    const read = describeDesign(result.doc).video as Record<string, unknown>
    expect(read.beats).toEqual({ bpm: 120, beatsPerBar: 4, firstBeat: 750 })
    expect(describeDesign(video()).video).not.toHaveProperty('beats')
  })

  it('a local file is read by the host before the batch, never in the app', async () => {
    const result = applyDesignOps(
      video(),
      [{ op: 'addAudioClip', file: '/tmp/voice.mp3', start: 4000 }],
      { audio: new Map([['file:/tmp/voice.mp3', { src: MP3, name: 'voice', duration: 2500 }]]) },
    )
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.doc.audio![1]).toMatchObject({
      track: 'voice',
      name: 'voice',
      start: 4000,
      duration: 2500,
    })
    editor.loadDoc(video())
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'f', attachmentIds: [] }))
    const refused = value(
      await agent.execute({
        runId: 'f',
        call: {
          id: 'c',
          name: 'design_apply',
          input: { ops: [{ op: 'addAudioClip', file: 'a.mp3' }] },
        },
      }),
    )
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('CLI only')
    agent.dispose()
  })

  it("the agent's export asks before it starts", async () => {
    editor.loadDoc(video())
    const before = editor.doc
    const agent = createArtboardAgentSurface()
    const names = value(await agent.inspect({})).manifest.tools.map((t) => t.name)
    expect(names).toContain('export_video')
    value(await agent.beginRun({ runId: 'x', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'x',
        call: {
          id: 'c',
          name: 'export_video',
          input: { format: 'webm', resolution: '720', sound: true },
        },
      }),
    )
    // nothing is exported: the Export dialog opens set as asked, the user presses Export
    expect(result.mutated).toBeFalsy()
    expect(ui.dialog).toBe('export')
    expect(ui.exportPreset).toEqual({ format: 'webm', resolution: '720', sound: true })
    expect(editor.doc).toBe(before)
    agent.dispose()
    // a design has no such tool
    editor.loadDoc(createDocument({ width: 100, height: 100 }))
    const other = createArtboardAgentSurface()
    expect(value(await other.inspect({})).manifest.tools.map((t) => t.name)).not.toContain(
      'export_video',
    )
    other.dispose()
  })

  it('the video guide and prompt describe scenes, times, triggers and audio', async () => {
    const topic = artboardGuideTopics().find((t) => t.name === 'video')!
    const text = topic.text()
    for (const word of [
      'setSceneLength',
      'setElementTime',
      'retimeAnimation',
      'addAudioClip',
      'loop',
    ])
      expect(text).toContain(word)
    expect(designOpCatalogBody().groups.map((g) => g.name)).toContain('video')
    editor.loadDoc(video())
    const agent = createArtboardAgentSurface()
    const prompt = value(await agent.inspect({})).manifest.systemPrompt
    expect(prompt).toContain('This document is a video')
    agent.dispose()
  })

  it('the video prompt asks for a storyboard before a new video', async () => {
    editor.loadDoc(video())
    const agent = createArtboardAgentSurface()
    const prompt = value(await agent.inspect({})).manifest.systemPrompt
    expect(prompt).toMatch(/new video[^.]*first[^.]*treatment and the shot table/)
    expect(prompt).toContain('observe column')
    expect(prompt).toMatch(/wait for the user to confirm[^.]*only then call the ops/)
    agent.dispose()
  })

  it("write_design writes a video's scenes and design_check accepts its kind", async () => {
    expect(checkDesign(video()).errors).toEqual([])
    editor.loadDoc(video())
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'write', attachmentIds: [] }))
    const call = async (name: string, input: Record<string, unknown>) =>
      value(await agent.execute({ runId: 'write', call: { id: name, name, input } }))
    const written = await call('write_design', {
      document: {
        pages: [
          { elements: [{ type: 'text', text: 'Step 1', x: 100, y: 100, width: 600 }] },
          { elements: [{ type: 'text', text: 'Step 2', x: 100, y: 100, width: 600 }] },
        ],
      },
    })
    expect(written.isError, written.output).toBeFalsy()
    expect(editor.doc.kind).toBe('video')
    expect(editor.doc.pages).toHaveLength(2)
    const checked = JSON.parse((await call('design_check', {})).output)
    expect(JSON.stringify(checked)).not.toContain('unknown kind')
    // design_check lists a video's motion findings (docs/spec/motion/checker.md): two
    // still scenes stand still
    expect(checked.motion.measures.scenes).toBe(2)
    expect(checked.motion.findings).toContainEqual(
      expect.objectContaining({ check: 'still', level: 'fail', scene: 0 }),
    )
    value(await agent.endRun({ runId: 'write' }))
    agent.dispose()
  })

  it('the caption ops change the document through undoable operations', async () => {
    editor.loadDoc(video())
    const before = editor.doc
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [
      {
        op: 'setCaptions',
        cues: [
          { start: 0, end: 1500, text: 'Hello' },
          { start: 1500, end: 3000, text: 'World' },
        ],
      },
      { op: 'addCaption', start: 4000, text: 'Later', id: 'late' },
      { op: 'setCaption', id: 'late', start: 5000, end: 6500 },
      { op: 'setCaptionStyle', size: 0.07, position: 'top', background: 'outline' },
    ]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    value(await agent.endRun({ runId: 'r' }))
    const cues = editor.doc.captions!.cues
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([
      [0, 1500, 'Hello'],
      [1500, 3000, 'World'],
      [5000, 6500, 'Later'],
    ])
    expect(editor.doc.captions!.style).toEqual({
      size: 0.07,
      position: 'top',
      background: 'outline',
    })
    // design read shows the cues and the style
    const read = describeDesign(editor.doc) as { video: { captions: unknown } }
    expect(read.video.captions).toEqual({ cues, style: editor.doc.captions!.style })
    // the batch is one undo step
    editor.undo()
    expect(editor.doc).toEqual(before)
    agent.dispose()
    // overlaps, bad times and unknown ids are refused with the reason
    const first = applyDesignOps(video(), ops.slice(0, 1))
    if ('failure' in first) throw new Error(first.failure.error)
    const doc = first.doc
    const refused = (op: Record<string, unknown>) => {
      const r = applyDesignOps(doc, [op])
      return 'failure' in r ? r.failure.error : null
    }
    expect(refused({ op: 'addCaption', start: 1000, text: 'x' })).toMatch(/overlaps caption/)
    expect(refused({ op: 'addCaption', start: 5000, end: 5100, text: 'x' })).toMatch(
      /end 5100 is outside/,
    )
    expect(refused({ op: 'removeCaption', id: 'nope' })).toMatch(/no caption "nope"/)
    expect(refused({ op: 'setCaptions', file: 'a.srt' })).toMatch(/CLI only/)
    expect(refused({ op: 'setCaptionStyle', font: 'No Such Face' })).toMatch(/unknown font/)
    // other kinds refuse them
    const design = { ...video(), kind: 'design' as const }
    expect('failure' in applyDesignOps(design, ops.slice(0, 1))).toBe(true)
  })

  it('setFilm sets and resets the film settings and rejects out-of-range values', () => {
    const set = (doc: ArtboardDocument, ops: Record<string, unknown>[]) => {
      const r = applyDesignOps(doc, ops)
      if ('failure' in r) throw new Error(r.failure.error)
      return r.doc
    }
    const doc = set(video(), [
      { op: 'setFilm', grain: 0.3, contrast: 1.1, temperature: 0.2, shutter: 90, sharp: ['title'] },
    ])
    expect(doc.film).toEqual({ grain: 0.3, contrast: 1.1, temperature: 0.2, shutter: 90 })
    expect(doc.pages[0]!.elements[0]!.motionBlur).toBe(false)
    const read = describeDesign(doc) as { video: { film: unknown } }
    expect(read.video.film).toEqual({ ...doc.film, sharp: ['title'] })
    // null resets a field; sharp [] clears every opt-out; nothing left: no film at all
    const reset = set(doc, [
      { op: 'setFilm', grain: null, contrast: null, temperature: null, shutter: null, sharp: [] },
    ])
    expect(reset.film).toBeUndefined()
    expect(reset.pages[0]!.elements[0]!.motionBlur).toBeUndefined()
    expect('film' in (describeDesign(reset) as { video: object }).video).toBe(false)
    const refused = (op: Record<string, unknown>) => {
      const r = applyDesignOps(video(), [op])
      return 'failure' in r ? r.failure.error : null
    }
    expect(refused({ op: 'setFilm', grain: 2 })).toMatch(/grain/)
    expect(refused({ op: 'setFilm', samples: 3.5 })).toMatch(/samples/)
    expect(refused({ op: 'setFilm', sharp: ['nope'] })).toMatch(/no element "nope"/)
    expect(refused({ op: 'setFilm' })).toMatch(/give a field/)
    expect(
      'failure' in applyDesignOps({ ...video(), kind: 'design' }, [{ op: 'setFilm', grain: 0.2 }]),
    ).toBe(true)
  })

  it('setFilm sets, merges and removes the bloom and rejects out-of-range values', () => {
    const set = (doc: ArtboardDocument, ops: Record<string, unknown>[]) => {
      const r = applyDesignOps(doc, ops)
      if ('failure' in r) throw new Error(r.failure.error)
      return r.doc
    }
    const keys = [
      { at: 2000, value: 0.2 },
      { at: 2033, value: 0.28, ease: 'ease-out' },
      { at: 2233, value: 0.2 },
    ]
    const doc = set(video(), [{ op: 'setFilm', bloom: { threshold: 0.55, gain: 0.2 } }])
    expect(doc.film).toEqual({ bloom: { threshold: 0.55, gain: 0.2 } })
    // the fields given merge into the bloom; keys replace its keys
    const keyed = set(doc, [{ op: 'setFilm', bloom: { radius: 16, keys } }])
    expect(keyed.film).toEqual({ bloom: { threshold: 0.55, gain: 0.2, radius: 16, keys } })
    expect((describeDesign(keyed) as { video: { film: unknown } }).video.film).toEqual(keyed.film)
    expect(set(keyed, [{ op: 'setFilm', bloom: null }]).film).toBeUndefined()
    const refused = (op: Record<string, unknown>) => {
      const r = applyDesignOps(video(), [op])
      return 'failure' in r ? r.failure.error : null
    }
    expect(refused({ op: 'setFilm', bloom: { gain: 3 } })).toMatch(/gain/)
    expect(refused({ op: 'setFilm', bloom: { threshold: 1 } })).toMatch(/threshold/)
    expect(refused({ op: 'setFilm', bloom: { glow: 1 } })).toMatch(/glow/)
    expect(refused({ op: 'setFilm', bloom: { keys: [{ at: 0, value: 5 }] } })).toMatch(/value/)
  })

  it('the media clip ops change the document through undoable operations', async () => {
    const doc = video()
    doc.pages[0]!.elements.push({
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
      id: 'v',
      duration: 6000,
      time: { start: 500, end: 3500 },
    })
    editor.loadDoc(doc)
    const before = editor.doc
    const agent = createArtboardAgentSurface({})
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [
      { op: 'setMediaClip', id: 'v', offset: 1000, rate: 2, muted: true, fadeIn: 200, volume: 0.5 },
      { op: 'splitElement', id: 'v', at: 1500, newId: 'v2' },
    ]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    value(await agent.endRun({ runId: 'r' }))
    const els = editor.doc.pages[0]!.elements
    const at = els.findIndex((e) => e.id === 'v')
    expect(els[at]).toMatchObject({
      time: { start: 500, end: 1500 },
      clip: { offset: 1000, rate: 2, muted: true, fadeIn: 200 },
      volume: 0.5,
    })
    expect(els[at + 1]).toMatchObject({
      id: 'v2',
      time: { start: 1500, end: 3500 },
      clip: { offset: 3000, rate: 2, muted: true },
    })
    // design read shows each clip and its source's length
    const read = describeDesign(editor.doc) as unknown as {
      video: { scenes: { elements: { id: string; source?: number; clip?: unknown }[] }[] }
    }
    expect(read.video.scenes[0]!.elements.find((e) => e.id === 'v2')).toMatchObject({
      source: 6000,
      clip: { offset: 3000, rate: 2, muted: true },
    })
    // one batch is one undo step
    expect(value(await agent.undoRun({ runId: 'r' }))).toBe('undone')
    expect(editor.doc).toBe(before)
    // out of range: a rate, an offset past the source, a split outside the time; not media
    const cases: [unknown, [number, number]][] = [
      [{ op: 'setMediaClip', id: 'v', rate: 8 }, [0.25, 4]],
      [{ op: 'setMediaClip', id: 'v', offset: 7000 }, [0, 5999]],
      [{ op: 'splitElement', id: 'v', at: 3450 }, [600, 3400]],
    ]
    for (const [op, range] of cases)
      expect(applyDesignOps(doc, [op]), JSON.stringify(op)).toMatchObject({
        failure: { reason: 'out_of_range', valid_range: range },
      })
    expect(applyDesignOps(doc, [{ op: 'setMediaClip', id: 'box', rate: 2 }])).toMatchObject({
      failure: { error: expect.stringContaining('only video and audio elements') },
    })
    agent.dispose()
  })

  // docs/spec/video.md, 11, Slots: no new ops
  it('design read lists a slot and a video src fills it in place', () => {
    const doc = video()
    doc.pages[0]!.elements.push(
      createImage({
        id: 'slot',
        slot: 'video',
        name: 'Product clip',
        radius: 12,
        time: { start: 0, end: 2000 },
      }),
      createImage({ id: 'still', slot: 'picture' }),
      createImage({
        id: 'sample',
        slot: 'screenshot',
        src: 'data:image/png;base64,AA',
        picture: 'app-home.webp',
      }),
    )
    const read = describeDesign(doc).pages[0]!.elements
    expect(read.find((e) => e.id === 'slot')!.src).toBe('(empty video slot)')
    expect(read.find((e) => e.id === 'sample')!.src).toBe(
      '(screenshot slot, sample: app-home.webp)',
    )
    const ops = [
      { op: 'updateElement', id: 'slot', set: { src: 'data:video/webm;base64,AAAA' } },
      { op: 'updateElement', id: 'still', set: { src: 'data:image/png;base64,AA' } },
    ]
    const out = applyDesignOps(doc, ops)
    expect(out).not.toHaveProperty('failure')
    const els = (out as { doc: ArtboardDocument }).doc.pages[0]!.elements
    expect(els.find((e) => e.id === 'slot')).toMatchObject({
      type: 'media',
      kind: 'video',
      src: 'data:video/webm;base64,AAAA',
      mimeType: 'video/webm',
      fit: 'cover',
      name: 'Product clip',
      time: { start: 0, end: 2000 },
      clipShape: { inset: [0, 0, 0, 0], round: 12 },
    })
    const still = els.find((e) => e.id === 'still')!
    expect(still.type).toBe('image')
    expect(still).not.toHaveProperty('slot')
    expect(checkDesign((out as { doc: ArtboardDocument }).doc).errors).toEqual([])
  })
})
