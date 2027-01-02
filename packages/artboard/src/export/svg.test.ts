// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, cleanup } from '@testing-library/svelte'
import LineBody from '../components/canvas/LineBody.svelte'
import ShapeBody from '../components/canvas/ShapeBody.svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { importPptx } from '@gladoffice/pptx-artboard'
import type { GroupElement, LineElement, ShapeElement } from '../types'
import { createDocument, createImage, createLine, createShape, createText } from '../utils/factory'
import { measureTextLines } from './measureText'
import { pageToSvg, scalePath } from './svg'
import { shapeById } from '../data/shapes'
import { styleRange } from '../text/runs'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { connectorSvg } from '../utils/connectors'
import { flushSync, mount, unmount } from 'svelte'
import TextBody from '../components/canvas/TextBody.svelte'
import type { CanvasElement, TextElement } from '../types'
import { usage } from '../fonts/embed'
import { readDublinCore } from '@gladoffice/gladformat/metadata-dc'

it('imported paragraph markers draw on the canvas and in SVG exports', async () => {
  const { doc } = await importPptx(
    new Uint8Array(
      readFileSync(
        resolve(
          import.meta.dirname,
          '../../../../fixtures/slides/02-text-autofit-columns-bullets.pptx',
        ),
      ),
    ),
  )
  const flat = (els: CanvasElement[]): TextElement[] =>
    els.flatMap((e) => (e.type === 'group' ? flat(e.children) : e.type === 'text' ? [e] : []))
  const boxes = flat(doc.pages[2]!.elements)
  for (const [prefix, expected] of [
    ['Custom character', ['➤', '✓', '–', 'o', '', '']],
    ['Arabic with', ['1.', '2.', '(a)', '(b)', '3.', 'IV.', 'V.', '①', '②']],
  ] as const) {
    const el = boxes.find((e) => e.text.startsWith(prefix))!
    const host = document.body.appendChild(document.createElement('div'))
    const app = mount(TextBody, { target: host, props: { el } })
    flushSync()
    try {
      const markers = [...host.querySelectorAll<HTMLElement>('[data-list-marker]')]
      expect(markers.map((m) => m.textContent)).toEqual(expected)
      if (prefix === 'Custom character') {
        expect(markers[2]!.style.fontSize).toBe('24px')
        expect(markers[2]!.parentElement!.style.paddingInlineStart).toBe('72px')
        const img = markers[4]!.querySelector('img')!
        expect(img.src).toMatch(/^data:image\/png;base64,/)
        expect(img.height).toBe(36)
      }
      const one = createDocument({ width: doc.width, height: doc.height })
      one.pages[0]!.elements = [el]
      const svg = parse(pageToSvg(one, 0))
      if (prefix === 'Custom character') {
        expect(usage(one.pages).get('Courier New')?.chars.has(111)).toBe(true)
        expect(usage(one.pages).get('Arial')?.chars.has(8211)).toBe(true)
      }
      for (const m of expected.filter(Boolean)) expect(svg.documentElement.textContent).toContain(m)
      if (prefix === 'Custom character') {
        expect(svg.querySelector('image')!.getAttribute('href')).toMatch(/^data:image\/png;base64,/)
        expect(
          [...svg.querySelectorAll('tspan')]
            .find((s) => s.textContent === '–')!
            .getAttribute('font-size'),
        ).toBe('24')
      }
    } finally {
      await unmount(app)
      host.remove()
    }
  }
})

it('imported numbering renumbers after paragraphs are added, deleted or reordered', async () => {
  const { doc } = await importPptx(
    new Uint8Array(
      readFileSync(
        resolve(
          import.meta.dirname,
          '../../../../fixtures/slides/02-text-autofit-columns-bullets.pptx',
        ),
      ),
    ),
  )
  const flat = (els: CanvasElement[]): TextElement[] =>
    els.flatMap((e) => (e.type === 'group' ? flat(e.children) : e.type === 'text' ? [e] : []))
  const el = flat(doc.pages[2]!.elements).find((e) => e.text.startsWith('Arabic with'))!
  const ps = el.paragraphs!
  // delete "2.", add a paragraph after "IV." (Enter copies its marker), move "①" to the top
  const edited: TextElement = {
    ...el,
    paragraphs: [
      ps[7]!,
      ps[0]!,
      ps[2]!,
      ps[3]!,
      ps[4]!,
      ps[5]!,
      structuredClone(ps[5]!),
      ps[6]!,
      ps[8]!,
    ],
  }
  edited.text = edited.paragraphs!.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
  const expected = ['①', '1.', '(a)', '(b)', '2.', 'IV.', 'V.', 'VI.', '①']
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(TextBody, { target: host, props: { el: edited } })
  flushSync()
  try {
    const markers = [...host.querySelectorAll<HTMLElement>('[data-list-marker]')]
    expect(markers.map((m) => m.textContent)).toEqual(expected)
  } finally {
    await unmount(app)
    host.remove()
  }
  const one = createDocument({ width: doc.width, height: doc.height })
  one.pages[0]!.elements = [edited]
  const svg = parse(pageToSvg(one, 0))
  const spans = [...svg.querySelectorAll('tspan')].map((s) => s.textContent)
  for (const m of expected) expect(spans).toContain(m)
  expect(spans).not.toContain('3.')
  // the marker glyphs drawn are the ones embedded: "10." needs a 0
  one.pages[0]!.elements = [{ ...el, paragraphs: Array.from({ length: 10 }, () => ps[0]!) }]
  expect(usage(one.pages).get(ps[0]!.marker!.fontFamily!)?.chars.has(48)).toBe(true)
})

function parse(svg: string) {
  const dom = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(dom.querySelector('parsererror')).toBeNull()
  return dom
}

describe('scalePath', () => {
  it('scales absolute and relative commands, arcs keep their flags', () => {
    expect(scalePath('M0,0H100V100H0Z', 2, 0.5)).toBe('M0 0H200V50H0Z')
    expect(scalePath('M50,0 A50,50 0 1,1 49.99,0Z', 2, 1)).toBe('M100 0A100 50 0 1 1 99.98 0Z')
    expect(scalePath('m10 10l-5.5-5e1c1 1 2 2 3 3', 2, 2)).toBe('m20 20l-11 -100c2 2 4 4 6 6')
  })

  it('a small circle or ring still draws: no arc ends where it starts once rounded', () => {
    for (const id of ['circle', 'ring']) {
      const d = scalePath(shapeById(id).path, 0.3944, 0.3944)
      // every arc's end differs from where the path stood before it
      let at = ''
      for (const m of d.matchAll(/([MA])([^MAZ]*)/g)) {
        const n = m[2]!.trim().split(/[ ,]+/)
        const end = n.slice(-2).join(',')
        if (m[1] === 'A') expect(end, `${id}: ${d}`).not.toBe(at)
        at = end
      }
    }
  })
})

describe('pageToSvg', () => {
  const doc = () => createDocument({ width: 400, height: 300 })

  it('plain strokes render unchanged without strokeKind', () => {
    const doc = createDocument({ width: 400, height: 300 })
    doc.pages[0].elements.push(
      createShape({ id: 's1', stroke: '#112233', strokeWidth: 4, strokeStyle: 'dashed' }),
      createShape({
        id: 's2',
        shapeId: 'circle',
        x: 120,
        stroke: '#445566',
        strokeWidth: 2,
        strokeCompound: 'dbl',
      }),
      createShape({
        id: 's3',
        path: 'M0 100C30 0 70 0 100 100',
        x: 200,
        fill: 'transparent',
        stroke: '#000000',
        strokeWidth: 3,
        strokeCap: 'round',
      }),
      createLine({
        id: 'l1',
        y: 200,
        strokeWidth: 3,
        strokeStyle: 'dotted',
        startCap: 'circle',
        endCap: 'arrow',
      }),
      createLine({
        id: 'l2',
        y: 240,
        width: 200,
        height: 60,
        strokeWidth: 2,
        connector: { kind: 'elbow' },
      }),
    )
    expect(pageToSvg(doc, 0)).toMatchInlineSnapshot(`
      "<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="400" height="300" viewBox="0 0 400 300">
      <defs>
      <mask id="p1-1" maskUnits="userSpaceOnUse" x="-4" y="-4" width="208" height="208"><path d="M100 0A100 100 0 1 1 100 200A100 100 0 1 1 100 0Z" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="butt" stroke-linejoin="round"/><path d="M100 0A100 100 0 1 1 100 200A100 100 0 1 1 100 0Z" fill="none" stroke="#000" stroke-width="0.67" stroke-linecap="butt" stroke-linejoin="round"/></mask>
      </defs>
      <rect width="400" height="300" fill="#ffffff"/>
      <g transform="translate(100 100)" data-el-id="s1"><g><path d="M0 0H200V200H0Z" fill="#5b6cf4" stroke="#112233" stroke-width="4" stroke-linecap="butt" stroke-linejoin="round" stroke-dasharray="8 6"/></g></g>
      <g transform="translate(120 100)" data-el-id="s2"><g><path d="M100 0A100 100 0 1 1 100 200A100 100 0 1 1 100 0Z" fill="#5b6cf4"/><path d="M100 0A100 100 0 1 1 100 200A100 100 0 1 1 100 0Z" fill="none" stroke="#445566" stroke-width="2" stroke-linecap="butt" stroke-linejoin="round" mask="url(#p1-1)"/></g></g>
      <g transform="translate(200 100)" data-el-id="s3"><g><path d="M0 200C60 0 140 0 200 200" fill="transparent" stroke="#000000" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g></g>
      <g transform="translate(100 200)" data-el-id="l1"><g><line x1="5.5" y1="12" x2="294.5" y2="12" stroke="#1f232d" stroke-width="3" stroke-dasharray="0.3 6" stroke-linecap="round"/><circle cx="5" cy="12" r="4" fill="#1f232d"/><path d="M290 7L300 12L290 17" fill="none" stroke="#1f232d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g></g>
      <g transform="translate(100 240)" data-el-id="l2"><path d="M0 0H100V60H200" fill="none" stroke="#1f232d" stroke-width="2" stroke-linejoin="round" stroke-linecap="butt"/></g>
      </svg>
      "
    `)
  })

  it('drawn lines and outlines export to SVG as filled pieces', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({ id: 's', stroke: '#aa0000', strokeWidth: 6, strokeKind: 'brush' }),
      createLine({
        id: 'l',
        y: 200,
        stroke: '#00aa00',
        strokeWidth: 4,
        strokeKind: 'stitch',
        endCap: 'arrow',
      }),
      createLine({
        id: 'c',
        y: 240,
        width: 200,
        height: 60,
        stroke: '#0000aa',
        strokeWidth: 3,
        strokeKind: 'chalk',
        connector: { kind: 'elbow' },
      }),
    )
    const svg = pageToSvg(d, 0)
    // the same document, the same bytes
    expect(pageToSvg(d, 0)).toBe(svg)
    const dom = parse(svg)
    const el = (id: string) => dom.querySelector(`[data-el-id="${id}"]`)!
    // the shape keeps its fill without the plain outline
    const shape = el('s')
    expect(shape.querySelector('path')!.getAttribute('stroke')).toBeNull()
    expect(shape.querySelectorAll('g[fill="#aa0000"] > path').length).toBeGreaterThan(0)
    // the line's stitches, and its arrowhead as before
    const line = el('l')
    expect(line.querySelector('line')).toBeNull()
    expect(line.querySelectorAll('g[fill="#00aa00"] > path').length).toBe(1)
    expect(line.querySelector('path[stroke="#00aa00"]')).not.toBeNull()
    expect(el('c').querySelectorAll('g[fill="#0000aa"] > path').length).toBeGreaterThan(0)
  })

  it('a sketch fill exports to SVG as pieces in the fill colour under the outline', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({
        id: 's',
        fill: '#e4572e',
        fillSketch: { style: 'hachure', gap: 10 },
        stroke: '#222222',
        strokeWidth: 2,
      }),
    )
    const svg = pageToSvg(d, 0)
    expect(pageToSvg(d, 0)).toBe(svg)
    const shape = parse(svg).querySelector('[data-el-id="s"]')!
    const strokes = shape.querySelector('g[fill="#e4572e"]')!
    expect(strokes.querySelectorAll('path').length).toBeGreaterThan(3)
    // the outline after the strokes, and the outline itself unfilled
    const outline = strokes.nextElementSibling!
    expect(outline.getAttribute('fill')).toBe('none')
    expect(outline.getAttribute('stroke')).toBe('#222222')
    // the canvas draws the same pieces
    const { container } = render(ShapeBody, { el: d.pages[0].elements[0] as ShapeElement })
    const canvas = container.querySelector('[data-sketch-fill="hachure"] g[fill="#e4572e"]')!
    expect([...canvas.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(
      [...strokes.querySelectorAll('path')].map((p) => p.getAttribute('d')),
    )
    cleanup()
  })

  it('a sketch-filled preset keeps its shaded faces, as on the canvas', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({
        id: 'cube',
        shapeId: 'prst:cube',
        fill: '#3366aa',
        fillSketch: { style: 'dots' },
      }),
    )
    // the cube's two shaded faces: black and white at a fill opacity
    const SHADE = 'path[fill="#000000"][fill-opacity], path[fill="#ffffff"][fill-opacity]'
    const shape = parse(pageToSvg(d, 0)).querySelector('[data-el-id="cube"]')!
    const { container } = render(ShapeBody, { el: d.pages[0].elements[0] as ShapeElement })
    expect(container.querySelectorAll(SHADE)).toHaveLength(2)
    expect(shape.querySelectorAll(SHADE)).toHaveLength(2)
    cleanup()
  })

  it('a shader background wins over a hand-drawn fill in the SVG export, as on the canvas', async () => {
    const d = doc()
    d.pages[0].elements.push({
      ...createShape({ id: 'sky', fill: '#e4572e', fillSketch: { style: 'hachure' } }),
      animations: [
        {
          effect: 'shader-bg',
          duration: 20000,
          delay: 0,
          trigger: 'loop',
          order: 0,
          params: { preset: 'aurora' },
        },
      ],
    } as ShapeElement)
    const { exportSvg } = await import('./svg')
    const text = await (await exportSvg(d, [0])).text()
    const shape = parse(text).querySelector('[data-el-id="sky"]')!
    expect(shape.querySelector('g[fill="#e4572e"]')).toBeNull()
    expect(shape.querySelector('path[fill^="url("]')).not.toBeNull()
  })

  it('compound lines draw as bands', () => {
    const d = doc()
    d.pages[0].elements.push(
      createLine({ id: 'l', strokeWidth: 6, strokeCompound: 'dbl' }),
      createLine({
        id: 'c',
        y: 240,
        width: 200,
        height: 60,
        strokeWidth: 5,
        strokeCompound: 'tri',
        connector: { kind: 'curved' },
      }),
    )
    const dom = parse(pageToSvg(d, 0))
    const line = dom.querySelector('[data-el-id="l"] line')!
    const mask = dom.getElementById(line.getAttribute('mask')!.slice(5, -1))!
    expect([...mask.querySelectorAll('line')].map((b) => b.getAttribute('stroke-width'))).toEqual([
      '6',
      '2',
    ])
    const route = dom.querySelector('[data-el-id="c"] path[data-compound="tri"]')!
    const bands = dom.getElementById(route.getAttribute('mask')!.slice(5, -1))!
    expect([...bands.querySelectorAll('path')].map((b) => b.getAttribute('stroke'))).toEqual([
      '#fff',
      '#000',
      '#fff',
    ])
  })

  it('a shape draws its own path and exports it', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({ shapeId: 'circle', path: 'M0 0H100L50 100Z', width: 200, height: 100 }),
    )
    // the path wins over the library shape and stretches with the box
    expect(parse(pageToSvg(d, 0)).querySelector('path')!.getAttribute('d')).toBe(
      'M0 0H200L100 100Z',
    )
  })

  it('the SVG export writes font weights and picture filters as numbers', () => {
    const d = doc()
    const evil = '400"/><script>alert(1)</script><x a="' as unknown as number
    const warped = createText({ text: 'warp', fontWeight: evil, warp: { preset: 'textArchUp' } })
    const plain = createText({ text: 'ab', fontWeight: evil })
    styleRange(plain, 0, 1, { fontWeight: evil })
    const image = createImage({ src: 'data:image/png;base64,AAAA' })
    image.filters = { ...image.filters, brightness: evil, hueRotate: evil }
    d.pages[0].elements.push(warped, plain, image)
    const svg = pageToSvg(d, 0)
    expect(svg).not.toContain('<script')
    parse(svg)
  })

  it('a fixed-height text box aligns its text top, middle or bottom', () => {
    const baseline = (verticalAlign?: 'top' | 'middle' | 'bottom', autoHeight = false) => {
      const d = doc()
      d.pages[0].elements.push(
        createText({
          text: 'One line',
          fontSize: 20,
          lineHeight: 1,
          height: 200,
          autoHeight,
          verticalAlign,
        }),
      )
      return Number(parse(pageToSvg(d, 0)).querySelector('tspan')!.getAttribute('y'))
    }
    const top = baseline('top')
    expect(baseline(undefined)).toBe(top)
    expect(baseline('middle')).toBeCloseTo(top + 90, 5)
    expect(baseline('bottom')).toBeCloseTo(top + 180, 5)
    // a box that grows with its text has nothing to align
    expect(baseline('bottom', true)).toBe(top)
  })

  it('inner and perspective shadows draw as layers in the SVG export', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({ fill: '#4472c4', shadow: { x: 0, y: 10, blur: 8, color: '#000', sy: -0.5 } }),
      createShape({ fill: '#4472c4', shadow: { x: 4, y: 4, blur: 8, color: '#000', inner: true } }),
    )
    const svg = parse(pageToSvg(d, 0))
    expect(svg.querySelector('g[transform^="matrix("] > path')).not.toBeNull()
    expect(svg.querySelector('mask rect')).not.toBeNull()
    expect(svg.querySelectorAll('feDropShadow').length).toBe(0)
  })

  it('gradient and compound outlines draw in the SVG export', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({
        stroke: '#ff0000',
        strokeWidth: 9,
        strokeCap: 'round',
        strokeJoin: 'miter',
        strokeCompound: 'tri',
        strokeGradient: {
          type: 'linear',
          angle: 90,
          stops: [
            { color: '#ff0000', offset: 0 },
            { color: '#0000ff', offset: 1 },
          ],
        },
      }),
    )
    const svg = parse(pageToSvg(d, 0))
    const outline = svg.querySelector('path[mask]')!
    expect(outline.getAttribute('stroke')).toMatch(/^url\(#/)
    expect(outline.getAttribute('stroke-linejoin')).toBe('miter')
    expect(outline.getAttribute('stroke-linecap')).toBe('round')
    expect(svg.querySelectorAll('mask path').length).toBe(3)
  })

  it('a picture fill draws as a pattern in the SVG export', () => {
    const d = doc()
    const src = 'data:image/png;base64,iVBORw0KGgo='
    d.pages[0].elements.push(
      createShape({
        width: 200,
        height: 100,
        fillImage: { src, mode: 'tile', tile: { width: 32, height: 16 }, transparency: 0.25 },
      }),
    )
    const svg = parse(pageToSvg(d, 0))
    const pattern = svg.querySelector('pattern')!
    expect(svg.querySelector('path')!.getAttribute('fill')).toBe(`url(#${pattern.id})`)
    expect([pattern.getAttribute('width'), pattern.getAttribute('height')]).toEqual(['32', '16'])
    expect(pattern.querySelector('image')!.getAttribute('opacity')).toBe('0.75')
  })

  it('a pattern fill draws PowerPoint’s 8 × 8 cell in its two colours', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({
        width: 200,
        height: 100,
        fill: '#ff0000',
        fillPattern: { preset: 'ltHorz', fg: '#ff0000', bg: '#ffffff' },
      }),
    )
    const svg = parse(pageToSvg(d, 0))
    const pattern = svg.querySelector('pattern')!
    expect(svg.querySelector('g > path')!.getAttribute('fill')).toBe(`url(#${pattern.id})`)
    expect(pattern.getAttribute('viewBox')).toBe('0 0 8 8')
    expect([pattern.getAttribute('width'), pattern.getAttribute('height')]).toEqual(['12', '12'])
    expect(pattern.querySelector('rect')!.getAttribute('fill')).toBe('#ffffff')
    // light horizontal: one full row of the eight
    expect(pattern.querySelector('path')!.getAttribute('d')).toBe('M0 0h8v1h-8Z')
  })

  it('a bevel draws as a lit band inside the edge', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({ width: 200, height: 100, bevel: { width: 10, height: 10, preset: 'circle' } }),
    )
    const svg = parse(pageToSvg(d, 0))
    const band = svg.querySelector('path[clip-path]')!
    expect(band.getAttribute('stroke-width')).toBe('20')
    expect(svg.querySelectorAll('linearGradient stop').length).toBe(4)
  })

  it('a preset’s own lines and shades draw apart from its fill', () => {
    const d = doc()
    d.pages[0].elements.push(
      createShape({ shapeId: 'prst:cube', stroke: '#000000', strokeWidth: 2 }),
      createShape({ shapeId: 'prst:leftBracket', x: 300, width: 20 }),
    )
    const paths = [...parse(pageToSvg(d, 0)).querySelectorAll('g > path')]
    // the cube: fill, two shades, then its edges stroked with no fill
    expect(
      paths.slice(0, 4).map((p) => [p.getAttribute('fill'), p.getAttribute('stroke')]),
    ).toEqual([
      ['#5b6cf4', null],
      ['#000000', null],
      ['#ffffff', null],
      ['none', '#000000'],
    ])
    // the bracket comes as a line: no fill, an outline
    expect(paths[4]!.getAttribute('fill')).toBe('transparent')
    expect(paths[5]!.getAttribute('stroke')).toBe('#1f232d')
  })

  it('text box margins pad the SVG text', () => {
    const first = (insets?: { l: number; t: number; r: number; b: number }) => {
      const d = doc()
      d.pages[0].elements.push(
        createText({ text: 'One line', fontSize: 20, lineHeight: 1, height: 200, insets }),
      )
      const span = parse(pageToSvg(d, 0)).querySelector('tspan')!
      return [Number(span.getAttribute('x')), Number(span.getAttribute('y'))]
    }
    const [x, y] = first()
    expect(first({ l: 12, t: 30, r: 0, b: 0 })).toEqual([x! + 12, y! + 30])
  })

  it('a page is an svg with its size, background and fonts', () => {
    const d = doc()
    d.pages[0].background = {
      type: 'linear',
      angle: 90,
      stops: [
        { color: '#ff0000', offset: 0 },
        { color: '#0000ff', offset: 1 },
      ],
    }
    d.pages[0].elements = [createText({ text: 'Hi', fontFamily: 'Inter' })]
    const font = {
      family: 'Inter',
      path: 'inter/a.woff2',
      weight: [100, 900] as [number, number],
      range: 'U+0000-00FF',
      mime: 'font/woff2' as const,
      bytes: new Uint8Array([1, 2, 3]),
    }
    const svg = pageToSvg(d, 0, { fonts: [font] })
    const dom = parse(svg)
    expect(dom.documentElement.getAttribute('viewBox')).toBe('0 0 400 300')
    expect(dom.documentElement.getAttribute('width')).toBe('400')
    // the font travels inside the file: no request to anyone
    expect(svg).toContain('@font-face{font-family:"Inter"')
    expect(svg).toContain('src:url("data:font/woff2;base64,AQID")')
    expect(svg).toContain('unicode-range:U+0000-00FF')
    expect(svg).not.toMatch(/googleapis|gstatic|@import/)
    expect(dom.querySelector('defs linearGradient')).not.toBeNull()
  })

  it('shapes are scaled paths with fill, stroke, rotation, opacity and shadow', () => {
    const d = doc()
    d.pages[0].elements = [
      createShape({
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        fill: '#336699',
        stroke: '#000000',
        strokeWidth: 2,
        rotation: 30,
        opacity: 0.5,
        shadow: { x: 2, y: 4, blur: 8, color: 'rgba(0,0,0,0.3)' },
      }),
    ]
    const dom = parse(pageToSvg(d, 0))
    const path = dom.querySelector('path')!
    expect(path.getAttribute('d')).toBe('M0 0H100V50H0Z')
    expect(path.getAttribute('fill')).toBe('#336699')
    expect(path.getAttribute('stroke-width')).toBe('2')
    const g = path.closest('g[transform]')!
    expect(g.getAttribute('transform')).toBe('translate(10 20) rotate(30 50 25)')
    expect(g.getAttribute('opacity')).toBe('0.5')
    expect(dom.querySelector('filter feDropShadow')?.getAttribute('stdDeviation')).toBe('4')
  })

  it('a gradient shape references a gradient in defs', () => {
    const d = doc()
    d.pages[0].elements = [
      createShape({
        fill: {
          type: 'radial',
          angle: 0,
          stops: [
            { color: '#fff', offset: 0 },
            { color: '#000', offset: 1 },
          ],
        },
      }),
    ]
    const dom = parse(pageToSvg(d, 0))
    const id = dom.querySelector('defs radialGradient')!.getAttribute('id')
    expect(dom.querySelector('path')!.getAttribute('fill')).toBe(`url(#${id})`)
  })

  it('images are clipped to their frame with rounded corners', () => {
    const d = doc()
    d.pages[0].elements = [
      createImage({
        width: 200,
        height: 100,
        src: 'data:image/png;base64,AAAA',
        naturalAspect: 1,
        radius: 12,
      }),
    ]
    const dom = parse(pageToSvg(d, 0))
    const image = dom.querySelector('image')!
    expect(image.getAttribute('href')).toBe('data:image/png;base64,AAAA')
    expect(image.getAttribute('width')).toBe('200')
    expect(image.getAttribute('height')).toBe('200')
    const clip = dom.querySelector('clipPath rect')!
    expect(clip.getAttribute('rx')).toBe('12')
  })

  it('the SVG export clips a masked picture and draws its border and shadow along the shape', () => {
    const d = doc()
    const picture = createImage({
      width: 200,
      height: 100,
      src: 'data:image/png;base64,AAAA',
      naturalAspect: 1,
      radius: 'circle',
      flipH: true,
    })
    d.pages[0].elements = [
      Object.assign(picture, {
        mask: 'pill',
        borderColor: '#ffffff',
        borderWidth: 6,
        shadow: { x: 4, y: 4, blur: 8, color: '#00000066' },
      }),
    ]
    const dom = parse(pageToSvg(d, 0))
    // the mask wins over the circle: the clip is the pill's outline at 200 × 100 px
    const clip = dom.querySelector('clipPath path')!
    expect(clip.getAttribute('d')).toMatch(/^M50 0H150A50 50 /)
    expect(dom.querySelector('clipPath ellipse')).toBeNull()
    // the border is the same outline, stroked twice as wide inside the clip
    const clipped = dom.querySelector(`g[clip-path="url(#${clip.parentElement!.id})"]`)!
    const border = clipped.querySelector('path[stroke]')!
    expect(border.getAttribute('d')).toBe(clip.getAttribute('d'))
    expect(border.getAttribute('stroke-width')).toBe('12')
    // the flip turns the picture, not the shape
    expect(clipped.querySelector('g[transform*="scale(-1 1)"] image')).not.toBeNull()
    // the drop shadow is a filter on the group around the clip, so it is never clipped
    expect(clipped.parentElement!.getAttribute('filter')).toMatch(/^url\(#/)
  })

  it('text is real text: one tspan per line, aligned, weighted, colored, spaced', () => {
    const d = doc()
    d.pages[0].elements = [
      createText({
        x: 0,
        y: 0,
        width: 200,
        text: 'One\nTwo',
        fontSize: 20,
        fontWeight: 700,
        align: 'center',
        color: '#112233',
        letterSpacing: 0.1,
      }),
      createText({ width: 200, text: 'End', align: 'right' }),
    ]
    const dom = parse(pageToSvg(d, 0))
    const [first, second] = Array.from(dom.querySelectorAll('text'))
    expect(first.getAttribute('text-anchor')).toBe('middle')
    expect(first.getAttribute('font-weight')).toBe('700')
    expect(first.getAttribute('fill')).toBe('#112233')
    expect(first.getAttribute('letter-spacing')).toBe('2')
    expect(Array.from(first.querySelectorAll('tspan')).map((t) => t.textContent)).toEqual([
      'One',
      'Two',
    ])
    expect(first.querySelector('tspan')!.getAttribute('x')).toBe('100')
    expect(second.getAttribute('text-anchor')).toBe('end')
  })

  it('uses an injected measure for wrapped lines', () => {
    const d = doc()
    d.pages[0].elements = [createText({ text: 'a long line' })]
    const svg = pageToSvg(d, 0, {
      measure: () => [
        { y: 16, segments: [{ x: 0, text: 'a long' }] },
        { y: 36, segments: [{ x: 0, text: 'line' }] },
      ],
    })
    const dom = parse(svg)
    expect(Array.from(dom.querySelectorAll('tspan')).map((t) => t.textContent)).toEqual([
      'a long',
      'line',
    ])
  })

  it('svg export writes a tspan per run', () => {
    const d = doc()
    const el = createText({ text: 'Hello world\nnext', fontSize: 20, underline: true })
    styleRange(el, 6, 11, { fontWeight: 700, color: '#ff0000', fontSize: 40, underline: false })
    d.pages[0].elements = [el]
    const dom = parse(pageToSvg(d, 0))
    const text = dom.querySelector('text')!
    // with runs, decoration is per run
    expect(text.getAttribute('text-decoration')).toBeNull()
    const spans = Array.from(dom.querySelectorAll('tspan'))
    expect(spans.map((t) => t.textContent)).toEqual(['Hello ', 'world', 'next'])
    const [hello, world, next] = spans
    expect(hello.getAttribute('x')).toBe('0')
    expect(hello.getAttribute('text-decoration')).toBe('underline')
    // the second run flows on from the first
    expect(world.getAttribute('x')).toBeNull()
    expect(world.getAttribute('font-weight')).toBe('700')
    expect(world.getAttribute('fill')).toBe('#ff0000')
    expect(world.getAttribute('font-size')).toBe('40')
    expect(world.getAttribute('text-decoration')).toBeNull()
    expect(next.getAttribute('x')).toBe('0')

    // measured segments carry their run style and position
    const measured = parse(
      pageToSvg(d, 0, {
        measure: () => [
          {
            y: 30,
            segments: [
              { x: 0, text: 'Hello', style: {} },
              { x: 60, text: 'world', style: { fontWeight: 700, letterSpacing: 0.1 } },
            ],
          },
        ],
      }),
    )
    const [, bold] = Array.from(measured.querySelectorAll('tspan'))
    expect(bold.getAttribute('x')).toBe('60')
    expect(bold.getAttribute('font-weight')).toBe('700')
    expect(bold.getAttribute('letter-spacing')).toBe('2')
  })

  it('groups translate their children; lines are drawn; escapes text', () => {
    const d = doc()
    const group = {
      ...createShape({ x: 50, y: 60, width: 100, height: 100 }),
      type: 'group',
      children: [createText({ x: 5, y: 5, text: 'A & <B>' })],
    } as unknown as GroupElement
    d.pages[0].elements = [
      group,
      createLine({ x: 0, y: 100, width: 300, height: 4, strokeWidth: 2, stroke: '#ff0000' }),
    ]
    const dom = parse(pageToSvg(d, 0))
    expect(dom.querySelector('g[transform="translate(50 60)"]')).not.toBeNull()
    expect(dom.querySelector('text')!.textContent).toBe('A & <B>')
    expect(dom.querySelector('line')!.getAttribute('stroke')).toBe('#ff0000')
  })

  it('long pages use their own height', () => {
    const d = doc()
    d.pages[0].height = 2000
    expect(parse(pageToSvg(d, 0)).documentElement.getAttribute('viewBox')).toBe('0 0 400 2000')
  })
})

describe('background pictures in SVG', () => {
  it('a stretched picture fills the page; a tiled one repeats at its tile size', () => {
    const doc = createDocument({ width: 200, height: 100 })
    const src = 'data:image/png;base64,AA=='
    doc.pages[0].backgroundImage = { src, mode: 'stretch', transparency: 0.25 }
    expect(pageToSvg(doc, 0)).toContain(
      `<image href="${src}" width="200" height="100" preserveAspectRatio="none" opacity="0.75"/>`,
    )
    doc.pages[0].backgroundImage = { src, mode: 'tile', tile: { width: 20, height: 10 } }
    const svg = pageToSvg(doc, 0)
    expect(svg).toMatch(
      /<pattern id="p1-\d+" patternUnits="userSpaceOnUse" width="20" height="10">/,
    )
    expect(svg).toMatch(/fill="url\(#p1-\d+\)"/)
  })
})

describe('filled pictures in SVG', () => {
  it('a filled background picture covers the page in the SVG export', () => {
    const doc = createDocument({ width: 200, height: 100 })
    const src = 'data:image/png;base64,AA=='
    doc.pages[0].backgroundImage = { src, mode: 'fill', transparency: 0.25 }
    expect(pageToSvg(doc, 0)).toContain(
      `<image href="${src}" width="200" height="100" preserveAspectRatio="xMidYMid slice" opacity="0.75"/>`,
    )
  })

  it('a shape whose picture fill says fill covers its box', () => {
    const doc = createDocument({ width: 200, height: 100 })
    const src = 'data:image/png;base64,AA=='
    doc.pages[0].elements = [
      createShape({ width: 80, height: 40, fillImage: { src, mode: 'fill' } }),
    ]
    expect(pageToSvg(doc, 0)).toMatch(
      /<pattern [^>]*width="80" height="40"><image href="[^"]+" width="80" height="40" preserveAspectRatio="xMidYMid slice"\/>/,
    )
  })
})

describe('untrusted numbers never reach markup', () => {
  const payload = '2"/><image href="x" onerror="window.__pwned=1"/><path d="'

  it('a crafted stroke width in a .glad file cannot inject markup into a connector', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const line = createLine({ id: 'l', connector: { kind: 'straight' } })
    doc.pages[0].elements = [line]
    const file = JSON.parse(serializeDoc(doc))
    Object.assign(file.pages[0].elements[0], {
      strokeWidth: payload,
      rotation: payload,
      opacity: payload,
    })
    const parsed = parseGladOfficeFile(JSON.stringify(file))
    const el = parsed.pages[0]!.elements[0] as LineElement
    // numbers are required: a bad one takes the default
    expect([el.strokeWidth, el.rotation, el.opacity]).toEqual([3, 0, 1])
    for (const markup of [connectorSvg(el), pageToSvg(parsed, 0)]) {
      expect(markup).not.toContain('onerror')
      expect(markup).not.toContain('<image')
    }
  })

  it('connector markup writes its stroke width as a number', () => {
    const el = createLine({ connector: { kind: 'straight' }, endCap: 'arrow' })
    el.strokeWidth = payload as unknown as number
    const markup = connectorSvg(el)
    expect(markup).not.toContain('<image')
    expect(markup).toContain('stroke-width="1"')
  })
})

it('axis-aligned connectors have a nonzero SVG viewport', () => {
  for (const [width, height] of [
    [200, 0],
    [0, 200],
  ]) {
    const el = createLine({ width, height, connector: { kind: 'straight' }, endCap: 'triangle' })
    const { container } = render(LineBody, { el })
    const svg = container.querySelector('svg')!
    expect(Number(svg.getAttribute('width'))).toBeGreaterThan(0)
    expect(Number(svg.getAttribute('height'))).toBeGreaterThan(0)
    expect(svg.querySelector('path')!.getAttribute('d')).toBe(`M0 0L${width} ${height}`)
    cleanup()
  }
})

it('PowerPoint line details reach the exported SVG and canvas', async () => {
  const { doc } = await importPptx(
    new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, '../../../../fixtures/slides/03-shapes-fills-lines.pptx'),
      ),
    ),
  )
  const svg = pageToSvg(doc, 2)
  expect(svg).toContain('stroke-dasharray="100 37.5 12.5 37.5 12.5 37.5"')
  expect(svg).toContain('rx="12.5" ry="12.5"')
  const lines = doc.pages[2]!.elements.filter((e): e is LineElement => e.type === 'line')
  const { container } = render(LineBody, { el: lines[7]! })
  expect(container.querySelector('line[stroke-dasharray]')?.getAttribute('stroke-dasharray')).toBe(
    '100 37.5 12.5 37.5 12.5 37.5',
  )
  cleanup()
  const ends = render(LineBody, { el: lines[11]! })
  expect(ends.container.querySelector('path')!.getAttribute('d')).toBe(
    'M7.5 12L0 4.5L-7.5 12L0 19.5Z',
  )
  cleanup()
  const wave = doc.pages[4]!.elements.find((e) => e.name === 'Bezier wave') as ShapeElement
  const drawn = render(ShapeBody, { el: wave })
  // the wave, and the half-ellipse that is never filled, there and back
  expect(drawn.container.querySelector('path')!.getAttribute('d')!.match(/M/g)).toHaveLength(3)
  expect(pageToSvg(doc, 4)).toContain('M0 216')
  cleanup()
})

it('an SVG export writes text in the case the canvas shows, a word across two styles as one', () => {
  const doc = createDocument({ width: 400, height: 100 })
  const paragraphs = [{ runs: [{ text: "don't sh" }, { text: 'out loud', color: '#ff0000' }] }]
  doc.pages[0].elements = [
    createText({ text: "don't shout loud", paragraphs, textTransform: 'capitalize' }),
    createText({ text: 'LOUD', textTransform: 'lowercase' }),
  ]
  const texts = (svg: string) =>
    [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('text')].map(
      (el) => el.textContent,
    )
  expect(texts(pageToSvg(doc, 0))).toEqual(["Don't Shout Loud", 'loud'])
})

it('texts are measured with the spacing of a page, not of the interface', () => {
  const append = vi.spyOn(document.body, 'appendChild')
  // jsdom lays nothing out: only where the text stands counts here
  expect(() => measureTextLines(createText({ text: '中文ABC' }))).toThrow()
  const [host] = append.mock.calls[0]!
  append.mockRestore()
  // packages/ui/src/tokens.css: no space between scripts there
  expect((host as HTMLElement).matches('[data-artboard-page]')).toBe(true)
})

it('an SVG export carries the Info as Dublin Core', () => {
  const doc = createDocument({ width: 100, height: 100 })
  expect(pageToSvg(doc, 0)).not.toContain('<metadata')
  doc.info = {
    title: 'Poster <1>',
    authors: [{ name: 'Ann' }, { name: 'Bo', role: 'illustrator' }],
    keywords: ['sale'],
    license: 'CC0-1.0',
    company: 'Not in Dublin Core',
  }
  const svg = new DOMParser().parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
  expect(svg.querySelector('parsererror')).toBeNull()
  // Dublin Core holds names, not roles (docs/format/README.md, In other formats)
  expect(readDublinCore(svg.documentElement).info).toEqual({
    title: 'Poster <1>',
    keywords: ['sale'],
    authors: [{ name: 'Ann' }, { name: 'Bo' }],
    license: 'CC0-1.0',
  })
})
