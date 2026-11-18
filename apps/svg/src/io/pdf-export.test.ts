// SPDX-License-Identifier: Apache-2.0
import { unzlibSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  createBlankProject,
  createEllipse,
  createForeign,
  createGroup,
  createImage,
  createRect,
  createText,
} from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { exportPdf } from './pdf-export'

function projectOf(nodes: SceneNode[], overrides: Partial<Project> = {}): Project {
  return {
    ...createBlankProject(),
    width: 400,
    height: 200,
    background: 'rgba(0,0,0,0)',
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes
      .filter((node) => !nodes.some((n) => n.type === 'group' && n.children.includes(node.id)))
      .map((n) => n.id),
    ...overrides,
  }
}

/** Every stream of the file, inflated when it is compressed. */
function streams(bytes: Uint8Array): string {
  const text = new TextDecoder('latin1').decode(bytes)
  const out: string[] = []
  const pattern = /(?<!end)stream\r?\n/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    const start = match.index + match[0].length
    const end = text.indexOf('endstream', start)
    if (end < 0) break
    const raw = bytes.subarray(start, end)
    try {
      out.push(new TextDecoder('latin1').decode(unzlibSync(raw)))
    } catch {
      out.push(new TextDecoder('latin1').decode(raw))
    }
    pattern.lastIndex = end
  }
  return `${text}\n${out.join('\n')}`
}

const PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('exportPdf', () => {
  it('the page is the artboard in points', async () => {
    const { bytes } = await exportPdf(projectOf([]))
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(1)
    const { width, height } = pdf.getPage(0).getSize()
    expect(width).toBeCloseTo(300)
    expect(height).toBeCloseTo(150)
  })

  it('shapes are vector paths with their fill and stroke', async () => {
    const rect = createRect({
      id: 'r',
      width: 100,
      height: 50,
      transform: { x: 10, y: 20 },
      fill: { kind: 'solid', color: '#ff0000' },
      stroke: {
        paint: { kind: 'solid', color: '#0000ff' },
        width: 4,
        cap: 'round',
        join: 'bevel',
        dash: [6, 2],
        dashOffset: 1,
      },
    })
    const content = streams((await exportPdf(projectOf([rect]))).bytes)
    // the page's y-down space in points
    expect(content).toMatch(/0\.75 0 0 -0\.75 0 150 cm/)
    expect(content).toMatch(/1 0 0 rg/)
    expect(content).toMatch(/0 0 1 RG/)
    expect(content).toMatch(/4 w/)
    expect(content).toMatch(/1 J/)
    expect(content).toMatch(/2 j/)
    expect(content).toMatch(/\[6 2\] 1 d/)
    expect(content).toMatch(/\bB\b/)
    // a vector path, no picture
    expect(content).toMatch(/ c\b|\bl\b|\bc\n/)
    expect(content).not.toMatch(/\/Subtype\s*\/Image/)
  })

  it('a linear and a radial gradient become shadings', async () => {
    const stops = [
      { offset: 0, color: '#ffffff', opacity: 1 },
      { offset: 0.5, color: '#ff8800', opacity: 1 },
      { offset: 1, color: '#000000', opacity: 1 },
    ]
    const linear = createRect({
      id: 'a',
      fill: { kind: 'linear-gradient', from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, stops },
    })
    const radial = createEllipse({
      id: 'b',
      fill: {
        kind: 'radial-gradient',
        center: { x: 0, y: 0 },
        radius: 60,
        focal: { x: -20, y: -20 },
        stops,
      },
    })
    const content = streams((await exportPdf(projectOf([linear, radial]))).bytes)
    expect(content).toMatch(/\/ShadingType 2/)
    expect(content).toMatch(/\/ShadingType 3/)
    expect(content).toMatch(/\/Coords \[ -20 -20 0 0 0 60 \]/)
    expect(content).toMatch(/\/FunctionType 3/)
    expect(content).toMatch(/\/Pattern cs/)
  })

  it('opacity and colour alpha become graphics states', async () => {
    const inner = createRect({
      id: 'in',
      opacity: 0.5,
      fill: { kind: 'solid', color: 'rgba(0,128,0,0.5)' },
    })
    const group = createGroup({ id: 'g', opacity: 0.5, children: ['in'] })
    const content = streams((await exportPdf(projectOf([group, inner]))).bytes)
    // 0.5 × 0.5 down the tree, then the colour's own 0.5
    expect(content).toMatch(/\/ca 0\.125/)
  })

  it('the drawing is posed at the playhead', async () => {
    const rect = createRect({ id: 'box', width: 10, height: 10 })
    const project = projectOf([rect], {
      duration: 1000,
      tracks: [
        {
          id: 't',
          nodeId: 'box',
          property: 'x',
          keyframes: [
            { id: 'k0', time: 0, value: 0, easing: { kind: 'linear' } },
            { id: 'k1', time: 1000, value: 200, easing: { kind: 'linear' } },
          ],
        },
      ],
    })
    const at = (bytes: Uint8Array) => streams(bytes).match(/1 0 0 1 (\S+) 0 cm/)?.[1]
    expect(at((await exportPdf(project, { timeMs: 0 })).bytes)).toBe('0')
    expect(at((await exportPdf(project, { timeMs: 500 })).bytes)).toBe('100')
  })

  it('text without a carried font is Helvetica with a notice', async () => {
    const text = createText({ id: 't', text: 'Hello', fontFamily: 'Fancy Sans' })
    const result = await exportPdf(projectOf([text]))
    expect(streams(result.bytes)).toMatch(/Helvetica/)
    expect(result.notices).toContainEqual({
      key: 'export.pdf.textFont',
      vars: { fonts: 'Fancy Sans' },
    })
  })

  it('text with outlines is a path, with no font', async () => {
    const text = createText({ id: 't', text: 'Hi', fill: { kind: 'solid', color: '#123456' } })
    const result = await exportPdf(projectOf([text]), {
      text: { outlines: new Map([['t', 'M0 0 L10 0 L10 -10 Z']]) },
    })
    expect(streams(result.bytes)).not.toMatch(/Helvetica/)
    expect(result.notices).toEqual([])
  })

  it('kept markup and other pictures are left out with a notice', async () => {
    const foreign = createForeign({ id: 'f', markup: '<filter id="x"/>' })
    const webp = createImage({ id: 'w', href: 'data:image/webp;base64,AAAA' })
    const png = createImage({ id: 'p', href: PNG_1X1, width: 20, height: 10 })
    const result = await exportPdf(projectOf([foreign, webp, png]))
    expect(result.notices.map((notice) => notice.key).sort()).toEqual([
      'export.pdf.keptMarkup',
      'export.pdf.pictures',
    ])
    expect(streams(result.bytes)).toMatch(/\/Subtype\s*\/Image/)
  })
})
