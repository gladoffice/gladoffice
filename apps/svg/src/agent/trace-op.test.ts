// SPDX-License-Identifier: Apache-2.0
import {
  DEFAULTS,
  presetSettings,
  requestSettings,
  type TraceRequest,
  type TraceResult,
} from '@gladoffice/trace-wasm'
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { GroupNode, Project } from '../model/types'
import { applySvgOps, applySvgOpsWith, type HrefTracer } from './svg-ops'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

/** two squares, red and blue, in a 10 × 10 picture */
const RESULT: TraceResult = {
  width: 10,
  height: 10,
  palette: [
    [255, 0, 0],
    [0, 0, 255],
  ],
  background: -1,
  shapes: [0, 1].map((color) => ({
    color,
    subpaths: [
      [
        { type: 'M', x: color * 5, y: 0 },
        { type: 'L', x: color * 5 + 5, y: 0 },
        { type: 'L', x: color * 5 + 5, y: 5 },
        { type: 'Z' },
      ],
    ],
  })),
}

function withImage(): Project {
  const r = applySvgOpsWith(createBlankProject(), [
    { op: 'addImage', id: 'logo', href: PNG, x: 0, y: 0, width: 100, height: 100 },
  ])
  if ('failure' in r) throw new Error(r.failure.error)
  return r.project
}

describe('traceImage', () => {
  it('keepText reaches the tracer with its language, and a trace that kept no text says so', async () => {
    const asked: TraceRequest[] = []
    const op = { op: 'traceImage', image: 'logo', keepText: true, language: 'deu' }
    const text = { text: 'Hi', family: 'Lato', weight: 400, size: 2, color: '#20407a' }
    const texts = [{ ...text, x: 1, y: 4, rotation: 0, outline: [] }]
    const trace = async (result: TraceResult) => {
      const r = await applySvgOps(withImage(), [op], async (_href, request) => {
        asked.push(request)
        return result
      })
      if ('failure' in r) throw new Error(r.failure.error)
      return r
    }
    const kept = await trace({ ...RESULT, texts })
    expect(asked).toEqual([{ preset: 'auto', keepText: true, language: 'deu' }])
    // the tracer's own settings know neither
    expect(requestSettings(asked[0]!, () => DEFAULTS)).toEqual(DEFAULTS)
    expect(kept.records[0]!.warnings).toBeUndefined()
    const layers = Object.values(kept.project.nodes).filter((node) => node.type === 'text')
    expect(layers).toMatchObject([{ text: 'Hi', fontFamily: 'Lato', fontSize: 20 }])
    const none = await trace(RESULT)
    expect(none.records[0]!.warnings).toMatchObject([{ code: 'no_text_kept' }])
    const unread = await trace({ ...RESULT, texts: [], unread: 'offline' })
    expect(unread.records[0]!.warnings![0]!.message).toContain('could not be read (offline)')
  })

  it('svg_apply traceImage inserts one group per colour above the image and hides it', async () => {
    const asked: unknown[] = []
    const tracer: HrefTracer = async (href, request, box) => {
      asked.push([href, request, box])
      return RESULT
    }
    const project = withImage()
    const r = await applySvgOps(project, [{ op: 'traceImage', image: 'logo', colors: 2 }], tracer)
    if ('failure' in r) throw new Error(r.failure.error)
    // the box sizes a picture with no pixels of its own (an SVG)
    expect(asked).toEqual([[PNG, { preset: 'auto', colors: 2 }, { width: 100, height: 100 }]])
    const [id] = r.records[0]!.created!
    const group = r.project.nodes[id!] as GroupNode
    expect(group.name).toBe('Traced image')
    expect(group.children).toHaveLength(2)
    expect(r.project.rootIds.slice(-2)).toEqual(['logo', id])
    expect(r.project.nodes.logo!.visible).toBe(false)
    const kept = await applySvgOps(
      project,
      [{ op: 'traceImage', image: 'logo', keepOriginal: true }],
      tracer,
    )
    expect('project' in kept && kept.project.nodes.logo!.visible).toBe(true)
  })

  it("traceImage passes the dialog's settings over the preset, its palette as channels", async () => {
    const asked: TraceRequest[] = []
    const square = RESULT.shapes[0]!.subpaths[0]!
    const tracer: HrefTracer = async (_href, request) => {
      asked.push(request)
      // a corner off the pixel grid, for decimals
      return {
        ...RESULT,
        shapes: [{ color: 0, subpaths: [[{ ...square[0]!, x: 0.333 }, ...square.slice(1)]] }],
      }
    }
    const settings = {
      mode: 'bw',
      detail: 70,
      smoothness: 10,
      corners: 'sharp',
      layers: 'cutout',
      ignoreBackground: 'color',
      draw: 'centerline',
      perfectShapes: false,
      gradients: true,
      quality: 'high',
    } as const
    const r = await applySvgOps(
      withImage(),
      [
        {
          op: 'traceImage',
          image: 'logo',
          preset: 'lineart',
          ...settings,
          palette: { colors: ['#FF0000', '#00ff80'], strict: true },
          decimals: 0,
        },
      ],
      tracer,
    )
    if ('failure' in r) throw new Error(r.failure.error)
    const palette = {
      colors: [
        [255, 0, 0],
        [0, 255, 128],
      ],
      strict: true,
    }
    // decimals reach the tracer too: it rounds its curves before they come back
    expect(asked).toEqual([{ preset: 'lineart', ...settings, palette, decimals: 0 }])
    // the settings win over the preset's, the others stay the preset's
    expect(requestSettings(asked[0]!, () => DEFAULTS)).toEqual({
      ...presetSettings('lineart'),
      ...settings,
      palette,
      decimals: 0,
    })
    // decimals round the inserted paths, as the dialog's Advanced › decimals does
    const paths = Object.values(r.project.nodes).filter((node) => node.type === 'path')
    expect(paths.map((node) => (node as { d: string }).d).join(' ')).not.toContain('.')
    // out of the dialog's ranges, Subject (the app's model only), or a palette of more colours
    // than a label byte holds besides "none": refused
    const many = Array.from({ length: 255 }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`)
    for (const wrong of [
      { detail: 101 },
      { ignoreBackground: 'subject' },
      { decimals: 5 },
      { palette: { colors: many, strict: true } },
    ])
      expect(
        await applySvgOps(withImage(), [{ op: 'traceImage', image: 'logo', ...wrong }], tracer),
      ).toMatchObject({ failure: { index: 0 } })
  })

  it('traceImage refuses a layer that is not an image before the batch and a picture it cannot read', async () => {
    const tracer: HrefTracer = async () => {
      throw new Error('not a picture')
    }
    const project = withImage()
    expect(await applySvgOps(project, [{ op: 'traceImage', image: 'logo' }], tracer)).toMatchObject(
      { failure: { index: 0, error: 'the picture of logo cannot be traced: not a picture' } },
    )
    const added = await applySvgOps(
      createBlankProject(),
      [
        { op: 'addImage', id: 'pic', href: PNG, x: 0, y: 0, width: 10, height: 10 },
        { op: 'traceImage', image: 'pic' },
      ],
      async () => RESULT,
    )
    expect(added).toMatchObject({ failure: { index: 1, error: /before this batch/ } })
    expect(
      await applySvgOps(project, [{ op: 'traceImage', image: 'logo', preset: 'x' }]),
    ).toMatchObject({ failure: { index: 0, error: /preset/ } })
  })
})
