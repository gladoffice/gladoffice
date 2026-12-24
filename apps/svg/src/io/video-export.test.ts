// SPDX-License-Identifier: Apache-2.0
// Video and GIF export of the SVG editor (docs/spec/svg-editor.md, Export): the frame plan,
// the encoder choice and the frame loop, with fake sinks and a fake frame painter.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EncoderChoice, FrameSink } from '@gladoffice/artboard/video-encoder'
import { createBlankProject, createRect } from '../model/factories'
import type { Project } from '../model/types'

interface FakeSink extends FrameSink {
  kind: string
  added: number[]
  cancelled: boolean
}

const state = vi.hoisted(() => ({
  choice: null as EncoderChoice | null,
  sinks: [] as FakeSink[],
  /** resolves the pending `add`; the loop must wait for it */
  hold: false,
  release: [] as (() => void)[],
  log: [] as string[],
  /** the loop flag each GIF sink was opened with */
  gifLoops: [] as unknown[],
  /** the loop flag each APNG or WebP sink was opened with */
  imageLoops: [] as unknown[],
  /** the distinct frames the animated picture writer takes before it is full */
  imageBudget: Infinity,
}))

// The real encoder module is never loaded: its choice of codec is tested in the artboard
// package (encoder.test.ts); here the choice is given and only its consequences are checked.
vi.mock('@gladoffice/artboard/video-encoder', () => {
  const fake = (kind: string, ext: string, type: string): FakeSink => {
    const sink: FakeSink = {
      kind,
      added: [],
      cancelled: false,
      add: (n) => {
        state.log.push(`add ${n}`)
        sink.added.push(n)
        if (!state.hold) return Promise.resolve()
        return new Promise<void>((resolve) =>
          state.release.push(() => {
            state.log.push(`taken ${n}`)
            resolve()
          }),
        )
      },
      finish: async () => ({ blob: new Blob([new Uint8Array([1, 2, 3])], { type }), ext }),
      cancel: async () => {
        sink.cancelled = true
      },
    }
    state.sinks.push(sink)
    return sink
  }
  return {
    chooseEncoder: async (want: string) => (want === 'gif' ? { kind: 'gif' } : state.choice),
    browserEncoders: async () => ({}),
    webCodecsSink: async (_c: unknown, choice: { container: string; codec: string }) =>
      fake(`webcodecs:${choice.codec}`, choice.container, `video/${choice.container}`),
    recorderSink: (_c: unknown, choice: { container: string; mime: string }) =>
      fake(`recorder:${choice.mime}`, choice.container, choice.mime.split(';')[0]!),
    gifSink: (_c: unknown, _fps: number, loop?: boolean) => {
      state.gifLoops.push(loop)
      return fake('gif', 'gif', 'image/gif')
    },
  }
})
// the artboard's APNG and animated WebP sink; its writer is tested there (animated-image.test.ts)
vi.mock('@gladoffice/artboard/export/video/animated-image', () => {
  class AnimatedImageTooLargeError extends Error {}
  return {
    AnimatedImageTooLargeError,
    animatedImageFile: (format: string) =>
      format === 'apng'
        ? { mimeType: 'image/apng', ext: 'png' }
        : { mimeType: 'image/webp', ext: 'webp' },
    animatedImageFrames: (_c: unknown, format: 'apng' | 'webp', _fps: number, loop: boolean) => {
      state.imageLoops.push(loop)
      const sink: FakeSink = {
        kind: format,
        added: [],
        cancelled: false,
        add: async (n) => {
          if (sink.added.length === state.imageBudget) throw new AnimatedImageTooLargeError()
          sink.added.push(n)
        },
        finish: async () => ({ blob: new Blob(), ext: '' }),
        cancel: async () => undefined,
      }
      state.sinks.push(sink)
      return { add: sink.add, finish: () => new Uint8Array([4, 5]) }
    },
  }
})

import {
  AnimationTooLargeError,
  exportVideo,
  planFrames,
  VideoUnsupportedError,
  type FramePainter,
} from './video-export'

const AVC: EncoderChoice = { kind: 'webcodecs', container: 'mp4', codec: 'avc', fallback: false }

/** Loaded machines make the frame loop slow; waits are generous. */
const WAIT = { timeout: 20_000 }
const SLOW = 30_000

function movingProject(overrides: Partial<Project> = {}): Project {
  const rect = createRect({ id: 'box', name: 'Box', width: 40, height: 40 })
  return {
    ...createBlankProject(),
    width: 201,
    height: 101,
    fps: 10,
    duration: 1000,
    nodes: { [rect.id]: rect },
    rootIds: [rect.id],
    tracks: [
      {
        id: 'track',
        nodeId: rect.id,
        property: 'x',
        keyframes: [
          { id: 'a', time: 0, value: 0, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 100, easing: { kind: 'linear' } },
        ],
      },
    ],
    ...overrides,
  }
}

/** a painter that records each frame's SVG and the canvas size */
function recordingPainter(frames: { svg: string; width: number; height: number }[]): FramePainter {
  return async (svg, canvas) => {
    state.log.push(`draw ${frames.length}`)
    frames.push({ svg, width: canvas.width, height: canvas.height })
  }
}

beforeEach(() => {
  state.choice = AVC
  state.sinks = []
  state.hold = false
  state.release = []
  state.log = []
})

describe('planFrames', () => {
  it('the frame plan covers the duration at the fps with even video dimensions', () => {
    const plan = planFrames(movingProject(), { scale: 1 })
    expect(plan).toMatchObject({ fps: 10, width: 200, height: 100, count: 10 })
    expect([0, 1, 9].map(plan.timeMs)).toEqual([0, 100, 900])

    const faster = planFrames(movingProject({ duration: 2500 }), { scale: 2, fps: 24 })
    expect(faster).toMatchObject({ fps: 24, width: 402, height: 202, count: 60 })
    expect(faster.timeMs(12)).toBe(500)

    // a still drawing is one frame; a tiny one is never smaller than 2 × 2
    expect(
      planFrames(movingProject({ duration: 0, width: 1, height: 1 }), { scale: 1 }),
    ).toMatchObject({ count: 1, width: 2, height: 2 })
    // the frame sequence keeps odd sizes
    expect(planFrames(movingProject(), { scale: 1, even: false })).toMatchObject({
      width: 201,
      height: 101,
    })
  })
})

describe('exportVideo', () => {
  it(
    'frames are sampled at frame / fps and fed in order with back-pressure awaited',
    async () => {
      state.hold = true
      const frames: { svg: string; width: number; height: number }[] = []
      const progress: [number, number][] = []
      const running = exportVideo(movingProject(), {
        format: 'mp4',
        scale: 1,
        fps: 4,
        background: '#112233',
        onProgress: (frame, total) => progress.push([frame, total]),
        draw: recordingPainter(frames),
      })
      // each frame waits until the encoder takes it
      for (let n = 0; n < 4; n++) {
        await vi.waitFor(() => expect(state.release.length).toBe(n + 1), WAIT)
        expect(frames.length).toBe(n + 1)
        state.release[n]!()
      }
      const result = await running
      expect(result.mimeType).toBe('video/mp4')
      expect(result.extension).toBe('mp4')
      expect(result.notice).toBeUndefined()
      expect([...result.bytes]).toEqual([1, 2, 3])
      expect(state.sinks[0]!.kind).toBe('webcodecs:avc')
      expect(state.sinks[0]!.added).toEqual([0, 1, 2, 3])
      expect(state.log.filter((l) => !l.startsWith('draw'))).toEqual([
        'add 0',
        'taken 0',
        'add 1',
        'taken 1',
        'add 2',
        'taken 2',
        'add 3',
        'taken 3',
      ])
      // 4 fps over 1 s: 0, 250, 500, 750 ms
      expect(frames[0]!.svg).toContain('width="40"')
      expect(frames[1]!.svg).toContain('x="25"')
      expect(frames[2]!.svg).toContain('x="50"')
      expect(frames[3]!.svg).toContain('x="75"')
      expect(frames[0]!.svg).toContain('fill="#112233"')
      expect(frames[0]).toMatchObject({ width: 200, height: 100 })
      expect(progress).toEqual([
        [1, 4],
        [2, 4],
        [3, 4],
        [4, 4],
      ])
    },
    SLOW,
  )

  it(
    'a video without a background is drawn over white',
    async () => {
      const frames: { svg: string; width: number; height: number }[] = []
      await exportVideo(movingProject(), {
        format: 'webm',
        scale: 1,
        background: null,
        draw: recordingPainter(frames),
      })
      expect(frames[0]!.svg).toContain('fill="#ffffff"')
    },
    SLOW,
  )

  it(
    'the sink follows the chosen encoder, a fallback adds its notice, and no encoder is an error the dialog can show',
    async () => {
      const run = (format: 'mp4' | 'webm') =>
        exportVideo(movingProject({ duration: 200 }), {
          format,
          scale: 1,
          background: null,
          draw: recordingPainter([]),
        })

      expect((await run('mp4')).extension).toBe('mp4')
      expect(state.sinks.at(-1)!.kind).toBe('webcodecs:avc')

      state.choice = { kind: 'webcodecs', container: 'webm', codec: 'vp9', fallback: true }
      const webm = await run('mp4')
      expect(webm).toMatchObject({ extension: 'webm', mimeType: 'video/webm' })
      expect(webm.notice).toBe('export.video.fallbackWebm')
      expect(state.sinks.at(-1)!.kind).toBe('webcodecs:vp9')

      state.choice = { ...AVC, fallback: true }
      const mp4 = await run('webm')
      expect(mp4).toMatchObject({ extension: 'mp4', notice: 'export.video.fallbackMp4' })

      state.choice = { kind: 'recorder', container: 'webm', mime: 'video/webm', fallback: false }
      const recorded = await run('webm')
      expect(recorded).toMatchObject({ extension: 'webm', mimeType: 'video/webm' })
      expect(recorded.notice).toBeUndefined()
      expect(state.sinks.at(-1)!.kind).toBe('recorder:video/webm')

      state.choice = null
      const error = await run('mp4').catch((e: unknown) => e)
      expect(error).toBeInstanceOf(VideoUnsupportedError)
      expect((error as VideoUnsupportedError).key).toBe('export.video.unsupported')
    },
    SLOW,
  )

  it(
    'a GIF export feeds every frame to the GIF sink',
    async () => {
      state.choice = null
      const frames: { svg: string; width: number; height: number }[] = []
      const result = await exportVideo(movingProject(), {
        format: 'gif',
        scale: 0.5,
        fps: 5,
        background: null,
        draw: recordingPainter(frames),
      })
      expect(result).toMatchObject({ extension: 'gif', mimeType: 'image/gif' })
      expect(state.sinks).toHaveLength(1)
      expect(state.sinks[0]!.kind).toBe('gif')
      expect(state.sinks[0]!.added).toEqual([0, 1, 2, 3, 4])
      expect(frames).toHaveLength(5)
    },
    SLOW,
  )

  it(
    'a GIF of a drawing that plays once does not repeat',
    async () => {
      state.gifLoops = []
      const options = { format: 'gif', scale: 0.5, fps: 5, background: null } as const
      await exportVideo(movingProject(), { ...options, draw: recordingPainter([]) })
      await exportVideo(movingProject({ loop: false }), { ...options, draw: recordingPainter([]) })
      expect(state.gifLoops).toEqual([true, false])
    },
    SLOW,
  )

  it(
    'an APNG and an animated WebP have every frame, the exact size, the transparency and the Loop',
    async () => {
      state.choice = null
      state.imageLoops = []
      for (const format of ['apng', 'webp'] as const) {
        const frames: { svg: string; width: number; height: number }[] = []
        const result = await exportVideo(movingProject(), {
          format,
          scale: 1,
          fps: 5,
          background: null,
          draw: recordingPainter(frames),
        })
        expect(result).toMatchObject(
          format === 'apng'
            ? { extension: 'png', mimeType: 'image/apng' }
            : { extension: 'webp', mimeType: 'image/webp' },
        )
        expect(state.sinks.at(-1)!.added).toEqual([0, 1, 2, 3, 4])
        // no codec: the drawing's own odd size, and no white ground under a transparent one
        expect(frames[0]).toMatchObject({ width: 201, height: 101 })
        expect(frames.some((frame) => frame.svg.includes('fill="#ffffff"'))).toBe(false)
      }
      // a chosen ground is drawn as in a GIF
      const grounded: { svg: string; width: number; height: number }[] = []
      await exportVideo(movingProject({ loop: false }), {
        format: 'apng',
        scale: 1,
        fps: 5,
        background: '#112233',
        draw: recordingPainter(grounded),
      })
      expect(grounded[0]!.svg).toContain('fill="#112233"')
      // they repeat as the drawing's Loop says
      expect(state.imageLoops).toEqual([true, true, false])
    },
    SLOW,
  )

  it(
    'Cancel stops an APNG export and returns nothing',
    async () => {
      const controller = new AbortController()
      let drawn = 0
      const draw: FramePainter = async () => {
        if (++drawn === 2) controller.abort()
      }
      const error = await exportVideo(movingProject(), {
        format: 'apng',
        scale: 1,
        background: null,
        signal: controller.signal,
        draw,
      }).catch((e: unknown) => e)
      expect((error as DOMException).name).toBe('AbortError')
      expect(state.sinks[0]!.added).toEqual([0])
    },
    SLOW,
  )

  it(
    'an APNG or WebP too large to hold is refused with the dialog message, before its first frame when surely so',
    async () => {
      const refused = (
        format: 'apng' | 'webp',
        project: Project,
        scale = 1,
        draw = recordingPainter([]),
      ) => exportVideo(project, { format, scale, background: null, draw }).catch((e: unknown) => e)
      // 4,000 × 3,000 px for 60 s at 60 fps: 172 GB of raw pixels; nothing is drawn
      const frames: { svg: string; width: number; height: number }[] = []
      const huge = movingProject({ width: 4000, height: 3000, duration: 60_000, fps: 60 })
      const early = await refused('apng', huge, 1, recordingPainter(frames))
      expect(early).toBeInstanceOf(AnimationTooLargeError)
      expect((early as AnimationTooLargeError).key).toBe('export.animated.tooLarge')
      expect(frames).toHaveLength(0)
      // WebP holds at most 16,383 px a side
      const wide = movingProject({ width: 6000, height: 100, duration: 100 })
      expect(await refused('webp', wide, 3)).toBeInstanceOf(AnimationTooLargeError)
      expect(await refused('apng', wide, 3)).not.toBeInstanceOf(Error)
      // the writer's budget of distinct frames, reached on the way
      state.imageBudget = 3
      const full = await refused('webp', movingProject())
      state.imageBudget = Infinity
      expect(full).toBeInstanceOf(AnimationTooLargeError)
      expect(state.sinks.at(-1)!.added).toEqual([0, 1, 2])
    },
    SLOW,
  )

  it(
    'Cancel stops the export and returns nothing',
    async () => {
      const controller = new AbortController()
      const frames: { svg: string; width: number; height: number }[] = []
      const draw: FramePainter = async (svg, canvas) => {
        frames.push({ svg, width: canvas.width, height: canvas.height })
        if (frames.length === 3) controller.abort()
      }
      const error = await exportVideo(movingProject(), {
        format: 'mp4',
        scale: 1,
        background: null,
        signal: controller.signal,
        draw,
      }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(DOMException)
      expect((error as DOMException).name).toBe('AbortError')
      expect(frames).toHaveLength(3)
      expect(state.sinks[0]!.added.length).toBeLessThan(10)
      expect(state.sinks[0]!.cancelled).toBe(true)

      // already cancelled: no encoder is opened
      state.sinks = []
      const early = await exportVideo(movingProject(), {
        format: 'gif',
        scale: 1,
        background: null,
        signal: AbortSignal.abort(),
        draw,
      }).catch((e: unknown) => e)
      expect((early as DOMException).name).toBe('AbortError')
      expect(state.sinks).toHaveLength(0)
    },
    SLOW,
  )
})
