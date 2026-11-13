// SPDX-License-Identifier: Apache-2.0
// Save As SVG, PDF and PNG (docs/spec/viewers.md, CAD drawing › Save As).
import { inflateSync } from 'node:zlib'
import { flushSync } from 'svelte'
import { PDFDocument } from 'pdf-lib'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { describe, expect, it, vi } from 'vitest'
import { mountEditor } from '../src/index'
import { parseDxf } from '../src/parse'
import { drawingToPdf } from '../src/pdf'
import { PNG_SIDE, drawingToPng, pngSize } from '../src/png'
import { ascii, dxfGroups, entities, line } from './fixtures'

const twoLayers = ascii(
  dxfGroups({
    layers: [
      [
        [2, 'Walls'],
        [62, 1],
        [70, 0],
      ],
      [
        [2, 'Notes'],
        [62, 3],
        [70, 0],
      ],
    ],
    entities: [
      line(0, 0, 100, 50, [[8, 'Walls']]),
      line(0, 0, 10, 10, [[8, 'Notes']]),
      [
        [0, 'TEXT'],
        [8, 'Notes'],
        [10, 5],
        [20, 5],
        [40, 2],
        [1, 'Note'],
      ],
    ],
  }),
)

// jsdom has no popover API; the File menu calls it
HTMLElement.prototype.hidePopover ??= () => {}

describe('convert', () => {
  it('Save As SVG holds the visible layers', async () => {
    const container = document.body.appendChild(document.createElement('div'))
    const context: EditorContext = {
      file: {
        id: 'f',
        name: 'plan.dxf',
        bytes: twoLayers,
        mimeType: 'image/vnd.dxf',
        lastModified: 0,
      },
      platform: {} as Platform,
      lang: 'en',
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      request: vi.fn(),
      exportFile: vi.fn(async () => true),
      onOpenFailed: vi.fn(),
    }
    const handle = await mountEditor(container, context)
    flushSync()
    expect(handle.saveFormats!().map((format) => format.id)).toEqual(['svg', 'png', 'pdf'])
    container.querySelector<HTMLButtonElement>('[data-cad-layers]')!.click()
    flushSync()
    container.querySelectorAll<HTMLInputElement>('[data-cad-layer]')[1]!.click()
    flushSync()
    const saved = await handle.save({ format: 'svg' })
    expect(saved.name).toBe('plan.svg')
    const svg = new TextDecoder().decode(saved.bytes)
    expect(svg).toContain('data-name="Walls"')
    expect(svg).toContain('stroke="#ff0000"')
    expect(svg).not.toContain('data-name="Notes"')
    expect(svg).not.toContain('Note<')
    // on the dark ground first
    expect(svg).toContain('fill="#212830"')
    handle.dispose()
    container.remove()
  }, 30_000)

  it('Save As PDF writes one vector page', async () => {
    const drawing = await parseDxf(
      entities(
        line(0, 0, 100, 50),
        [
          [0, 'CIRCLE'],
          [8, '0'],
          [10, 50],
          [20, 25],
          [40, 10],
        ],
        [
          [0, 'SOLID'],
          [8, '0'],
          [10, 0],
          [20, 0],
          [11, 5],
          [21, 0],
          [12, 0],
          [22, 5],
          [13, 5],
          [23, 5],
        ],
        [
          [0, 'TEXT'],
          [8, '0'],
          [10, 5],
          [20, 5],
          [40, 2],
          [1, 'Room 1'],
        ],
        [
          [0, 'TEXT'],
          [8, '0'],
          [10, 5],
          [20, 9],
          [40, 2],
          [1, '房间'],
        ],
      ),
    )
    const { bytes, textLeftOut } = await drawingToPdf(drawing, { ground: 'light' })
    const pdf = await PDFDocument.load(bytes)
    expect(pdf.getPageCount()).toBe(1)
    const { width, height } = pdf.getPage(0).getSize()
    expect(Math.max(width, height)).toBeCloseTo(1190.55, 1)
    // the page's content streams, inflated
    const raw = Buffer.from(bytes).toString('latin1')
    let content = ''
    for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      try {
        content += inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1')
      } catch {
        content += m[1]
      }
    }
    expect(content).toMatch(/ c\n/) // the circle's Béziers
    expect(content).toContain('B*') // the filled SOLID
    expect(content).toContain('Tj') // text as text
    expect(content).not.toContain(' Tz') // no text is fitted
    expect(textLeftOut).toBe(true)
    // fitted text (Fit, 72 = 5) is squeezed to its length by horizontal scaling
    const fitted = await parseDxf(
      entities(line(0, 0, 100, 50), [
        [0, 'TEXT'],
        [8, '0'],
        [10, 0],
        [20, 0],
        [11, 10],
        [21, 0],
        [40, 4],
        [72, 5],
        [1, 'Squeezed text'],
      ]),
    )
    const squeezed = Buffer.from((await drawingToPdf(fitted, { ground: 'light' })).bytes)
    let text = ''
    for (const m of squeezed.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
      try {
        text += inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1')
      } catch {
        text += m[1]
      }
    }
    const tz = Number(/([\d.]+) Tz/.exec(text)?.[1])
    // 'Squeezed text' at a capital height of 4 is about 37 units wide; 10 is about 27 %
    expect(tz).toBeGreaterThan(15)
    expect(tz).toBeLessThan(40)
  })

  it('Save As PNG is the extent at 4096 px', async () => {
    const drawing = await parseDxf(entities(line(0, 0, 100, 50)))
    expect(pngSize(drawing)).toEqual({ width: PNG_SIDE, height: Math.round((54 / 104) * PNG_SIDE) })
    const rasterize = vi.fn(async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
    const png = await drawingToPng(drawing, { ground: 'dark' }, rasterize)
    expect(png[1]).toBe(0x50)
    const [svg, width, height] = rasterize.mock.calls[0] as unknown as [string, number, number]
    expect([width, height]).toEqual([4096, 2127])
    expect(svg).toContain('width="4096" height="2127"')
  })
})
