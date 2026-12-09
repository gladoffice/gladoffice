// SPDX-License-Identifier: Apache-2.0
// The Export dialog's Lottie, dotLottie, video and GIF through `exportAs`, with no dialog
// (docs/spec/conversions.md 10.7). The encoder module is faked: its codec choice is tested in
// the artboard package; here only what reaches it and what comes back are checked.
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { serializeSvgFile } from './io/svg-file'
import { createBlankProject, createRect } from './model/factories'
import type { Project } from './model/types'
import { mountEditor } from './index'

const encoder = vi.hoisted(() => ({
  /** what each export asked of the encoder: size and frame rate */
  probes: [] as { width: number; height: number; fps: number }[],
  sinks: [] as { kind: string; fps: number; frames: number }[],
  /** the desktop app's OpenH264 encoding: what it writes (a real MP4), null when it is not there */
  mp4: null as Uint8Array | null,
}))

/** an MP4's top-level boxes when their sizes add up to the whole file, else null */
function topBoxes(bytes: Uint8Array): string[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const names: string[] = []
  let at = 0
  for (; at + 8 <= bytes.length && view.getUint32(at) >= 8; at += view.getUint32(at))
    names.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)))
  return at === bytes.length ? names : null
}

/** the Text modes the Optimized SVG asked for (the fonts themselves are fetched in the browser) */
const textModes = vi.hoisted(() => [] as string[])
vi.mock('./io/svg-text-export', async (original) => ({
  ...(await original<typeof import('./io/svg-text-export')>()),
  prepareSvgText: async (_project: unknown, mode: string) => {
    textModes.push(mode)
    return { fontCss: '@font-face{font-family:"Embedded Sans"}', missing: ['Nope'] }
  },
}))

/** the desktop app's OpenH264 switch (docs/spec/desktop.md, OpenH264 from Cisco) */
const openH264 = vi.hoisted(() => ({ on: false }))
vi.mock('@gladoffice/platform/desktop-openh264', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/desktop-openh264')>()),
  openH264On: async () => openH264.on,
}))

vi.mock('@gladoffice/artboard/video-encoder', () => {
  const sink = (kind: string, fps: number, ext: string, type: string, bytes?: Uint8Array) => {
    const record = { kind, fps, frames: 0 }
    encoder.sinks.push(record)
    return {
      add: async () => {
        record.frames++
      },
      finish: async () => ({
        blob: new Blob([(bytes ?? new Uint8Array([7, 7, 7])) as BlobPart], { type }),
        ext,
      }),
      cancel: async () => undefined,
    }
  }
  return {
    chooseEncoder: async (want: string, env: { openh264?: unknown }) =>
      want === 'gif'
        ? { kind: 'gif' }
        : {
            kind: 'webcodecs',
            container: want,
            codec: want === 'mp4' ? 'avc' : 'vp9',
            fallback: false,
            ...(env.openh264 ? { openh264: true } : {}),
          },
    browserEncoders: async (width: number, height: number, fps: number) => {
      encoder.probes.push({ width, height, fps })
      return {}
    },
    webCodecsSink: async (
      _canvas: unknown,
      choice: { container: string; openh264?: true },
      fps: number,
    ) =>
      sink(
        choice.openh264 ? 'openh264' : 'webcodecs',
        fps,
        choice.container,
        `video/${choice.container}`,
        choice.openh264 ? encoder.mp4! : undefined,
      ),
    recorderSink: () => {
      throw new Error('not used')
    },
    gifSink: (_canvas: unknown, fps: number) => sink('gif', fps, 'gif', 'image/gif'),
  }
})
// the desktop app's OpenH264: offered only while a test sets what it writes
vi.mock('@gladoffice/artboard/video-openh264', () => ({
  nativeH264: () => (encoder.mp4 ? { ready: async () => true, state: () => 'ready' } : undefined),
  useOpenH264: async () => () => undefined,
}))

function animatedProject(): Project {
  const rect = createRect({ id: 'box', name: 'Box', width: 40, height: 40 })
  return {
    ...createBlankProject(),
    width: 320,
    height: 180,
    fps: 24,
    duration: 500,
    nodes: { [rect.id]: rect },
    rootIds: [rect.id],
    tracks: [
      {
        id: 'track',
        nodeId: rect.id,
        property: 'x',
        keyframes: [
          { id: 'a', time: 0, value: 0, easing: { kind: 'linear' } },
          { id: 'b', time: 500, value: 100, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

function svgFile(project: Project, name: string): OfficeFile {
  return {
    id: name,
    name,
    bytes: new TextEncoder().encode(serializeSvgFile(project)),
    mimeType: 'image/svg+xml',
    lastModified: 1,
  }
}

async function open(project: Project, name = 'wave.svg'): Promise<EditorHandle> {
  const host = document.body.appendChild(document.createElement('div'))
  const context: EditorContext = {
    file: svgFile(project, name),
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
  const handle = await mountEditor(host, context)
  flushSync()
  return handle
}

beforeEach(() => {
  encoder.probes = []
  encoder.sinks = []
  // jsdom draws nothing: a frame is painted on a stand-in 2D context
  vi.stubGlobal('VideoEncoder', class {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: () => undefined,
    drawImage: () => undefined,
  } as unknown as CanvasRenderingContext2D)
  Object.defineProperty(HTMLImageElement.prototype, 'decode', {
    configurable: true,
    value: async () => undefined,
  })
  Object.assign(URL, { createObjectURL: () => 'blob:frame', revokeObjectURL: () => undefined })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (HTMLImageElement.prototype as { decode?: unknown }).decode
  document.body.replaceChildren()
})

describe('SVG editor exportAs', () => {
  it('the SVG editor exports Optimized SVG, Lottie, dotLottie, video and GIF without its dialog', async () => {
    const handle = await open(animatedProject())
    expect(handle.exportFormats?.().map((entry) => entry.id)).toEqual([
      'optimized',
      'lottie',
      'dotlottie',
      'mp4',
      'webm',
      'gif',
    ])

    // the dialog's defaults, named apart from the drawing (svg-editor.md, Optimized SVG)
    const optimized = await handle.exportAs!('optimized')
    expect(optimized).toMatchObject({ name: 'wave-optimized.svg', mimeType: 'image/svg+xml' })
    expect(new TextDecoder().decode(optimized.bytes)).toMatch(/^<svg[^>]*>.*@keyframes/s)

    const lottie = await handle.exportAs!('lottie')
    expect(lottie).toMatchObject({ name: 'wave.json', mimeType: 'application/json' })
    const json = JSON.parse(new TextDecoder().decode(lottie.bytes)) as Record<string, unknown>
    expect(json).toMatchObject({ w: 320, h: 180 })

    const dot = await handle.exportAs!('dotlottie')
    expect(dot).toMatchObject({ name: 'wave.lottie', mimeType: 'application/zip' })
    const entries = unzipSync(dot.bytes)
    expect(JSON.parse(strFromU8(entries['manifest.json']!))).toMatchObject({
      animations: [{ id: 'wave', loop: true }],
    })
    expect(JSON.parse(strFromU8(entries['animations/wave.json']!))).toEqual(json)

    const progress: { done?: number; total?: number }[] = []
    const mp4 = await handle.exportAs!('mp4', { onProgress: (report) => progress.push(report) })
    expect(mp4).toMatchObject({ name: 'wave.mp4', mimeType: 'video/mp4' })
    expect([...mp4.bytes]).toEqual([7, 7, 7])
    // one report per frame: 0.5 s at the video group's 30 fps
    expect(progress.length).toBe(15)
    expect(progress.at(-1)).toEqual({ done: 15, total: 15 })

    const webm = await handle.exportAs!('webm')
    expect(webm).toMatchObject({ name: 'wave.webm', mimeType: 'video/webm' })

    const gif = await handle.exportAs!('gif')
    expect(gif).toMatchObject({ name: 'wave.gif', mimeType: 'image/gif' })
    handle.dispose()
  })

  it("a headless Optimized SVG takes the dialog's Text choice", async () => {
    const handle = await open(animatedProject())
    const svg = (file: OfficeFile) => new TextDecoder().decode(file.bytes)
    const embed = (await handle.exportAs!('optimized', { settings: { text: 'embed' } })) as
      OfficeFile | (OfficeFile & { notices: string[] })
    expect(svg(embed)).toContain('Embedded Sans')
    expect((embed as { notices: string[] }).notices).toEqual([expect.stringContaining('Nope')])
    await handle.exportAs!('optimized', { settings: { text: 'outline' } })
    await handle.exportAs!('optimized', { settings: { text: 'names' } })
    await handle.exportAs!('optimized')
    expect(textModes).toEqual(['embed', 'outline'])
    handle.dispose()
  })

  it('a headless SVG export passes the chosen settings to the encoder', async () => {
    const handle = await open(animatedProject())
    // defaults: 1080p at 30 fps, the drawing's 16:9 kept
    await handle.exportAs!('mp4')
    await handle.exportAs!('webm', { settings: { resolution: 720, fps: 60 } })
    await handle.exportAs!('gif')
    await handle.exportAs!('gif', { settings: { width: 360, fps: 10 } })
    expect(encoder.probes).toEqual([
      { width: 1920, height: 1080, fps: 30 },
      { width: 1280, height: 720, fps: 60 },
      { width: 720, height: 404, fps: 15 },
      { width: 360, height: 202, fps: 10 },
    ])
    expect(encoder.sinks.map(({ kind, fps, frames }) => [kind, fps, frames])).toEqual([
      ['webcodecs', 30, 15],
      ['webcodecs', 60, 30],
      ['gif', 15, 8],
      ['gif', 10, 5],
    ])
    handle.dispose()
  })

  it('a still drawing exports Lottie but refuses video and GIF with the dialog message', async () => {
    const handle = await open({ ...animatedProject(), tracks: [] })
    await expect(handle.exportAs!('lottie')).resolves.toMatchObject({ name: 'wave.json' })
    await expect(handle.exportAs!('gif')).rejects.toThrow('Add animation to export video or GIF.')
    handle.dispose()
  })

  it('a video export without a video encoder fails with a clear message', async () => {
    vi.stubGlobal('VideoEncoder', undefined)
    const handle = await open(animatedProject())
    await expect(handle.exportAs!('mp4')).rejects.toThrow('This browser cannot export video')
    // GIF needs no video encoder
    await expect(handle.exportAs!('gif')).resolves.toMatchObject({ mimeType: 'image/gif' })
    expect(encoder.probes).toHaveLength(1)
    // the Linux desktop app with OpenH264 on: an MP4 is written without one, WebM is not
    openH264.on = true
    // a real, playable MP4 (3 s of H.264), as OpenH264 and Mediabunny write it
    // (from the package folder, where the tests run; jsdom's import.meta.url is no file URL)
    encoder.mp4 = new Uint8Array(readFileSync('../../e2e/web/fixtures/motion/clip.mp4'))
    try {
      const mp4 = await handle.exportAs!('mp4')
      expect(mp4).toMatchObject({ name: expect.stringMatching(/\.mp4$/), mimeType: 'video/mp4' })
      expect(encoder.sinks.at(-1)!.kind).toBe('openh264')
      expect(mp4.bytes).toEqual(encoder.mp4)
      expect(topBoxes(mp4.bytes)).toEqual(['ftyp', 'moov', 'free', 'mdat'])
      await expect(handle.exportAs!('webm')).rejects.toThrow('This browser cannot export video')
    } finally {
      openH264.on = false
      encoder.mp4 = null
    }
    handle.dispose()
  })
})
