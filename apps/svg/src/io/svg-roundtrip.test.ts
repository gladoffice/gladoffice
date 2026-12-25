// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Project, SceneNode, Transform } from '../model/types'
import fixture from './__fixtures__/inkscape-sample.svg?raw'
import { exportStaticSvg } from './svg-export'
import { importSvg } from './svg-import'

function node(project: Project, name: string): SceneNode {
  const found = Object.values(project.nodes).find((candidate) => candidate.name === name)
  if (!found)
    throw new Error(
      `No node named ${name}; have ${Object.values(project.nodes)
        .map((n) => n.name)
        .join(', ')}`,
    )
  return found
}

/** Transforms survive the export rounded to six decimals, so compare them rounded. */
function roundedTransform(transform: Transform): Record<string, number | undefined> {
  return Object.fromEntries(
    Object.entries(transform).map(([key, value]) => [
      key,
      value === undefined ? undefined : Number(value.toFixed(4)),
    ]),
  )
}

/** Everything the round-trip must reproduce, ids excluded. */
function tree(project: Project, id: string): unknown {
  const current = project.nodes[id]
  if (!current) return null
  const { id: _id, transform, ...rest } = current
  return {
    ...rest,
    transform: roundedTransform(transform),
    ...(current.type === 'group'
      ? { children: current.children.map((childId) => tree(project, childId)) }
      : {}),
  }
}

function forest(project: Project): unknown[] {
  return project.rootIds.map((id) => tree(project, id))
}

const headEntry = (project: Project, marker: string): string => {
  const entry = project.preserved?.head.find((item) => item.includes(marker))
  if (!entry) throw new Error(`No preserved head entry containing ${marker}`)
  return entry
}

describe('lossless SVG round-trip', () => {
  const { project, warningMessages } = importSvg(fixture)

  it('keeps the root attributes the editor does not model', () => {
    expect(project.width).toBe(200)
    expect(project.height).toBe(120)
    const rootAttributes = project.preserved?.rootAttributes ?? {}
    expect(rootAttributes['xmlns:inkscape']).toBe('http://www.inkscape.org/namespaces/inkscape')
    expect(rootAttributes['inkscape:version']).toBe('1.3 (0e150ed6c4, 2023-07-21)')
    expect(rootAttributes.version).toBe('1.1')
    expect(rootAttributes.id).toBe('svg1')
    // the file's own size, which a save writes back (svg-save-keeps.test.ts)
    expect(rootAttributes).toMatchObject({ width: '200', height: '120', viewBox: '0 0 200 120' })
    expect(rootAttributes).not.toHaveProperty('xmlns')
  })

  it('decomposes a skew matrix exactly and keeps unmapped attributes', () => {
    const rect = node(project, 'skewed')
    expect(rect.transform.skewX).toBeCloseTo(26.565, 3)
    expect(rect.transform.rotation).toBeCloseTo(0, 6)
    expect(rect.transform.scaleX).toBeCloseTo(1, 6)
    expect(rect.transform.scaleY).toBeCloseTo(1, 6)
    expect(rect.transform.x).toBe(10)
    expect(rect.transform.y).toBe(20)
    expect(rect.attrs?.['fill-opacity']).toBe('0.8')
    expect(rect.attrs?.['clip-path']).toBe('url(#clipA)')
    expect(rect.attrs?.class).toBe('cls-1')
    expect(rect.attrs).not.toHaveProperty('style')
    expect(rect.fill).toEqual({ kind: 'solid', color: '#ff0000' })
    expect(rect.stroke?.paint).toEqual({ kind: 'solid', color: '#000000' })
    expect(warningMessages.some((message) => message.key === 'io.svg.singularTransform')).toBe(
      false,
    )
  })

  it('applies id rules from the stylesheet and preserves non-rendering children', () => {
    const path = node(project, 'special')
    expect(path.opacity).toBe(0.5)
    expect(path.preservedChildren).toContain('<title>Path title</title>')
    expect(path.attrs?.id).toBe('special')
  })

  it('maps the gradient and the plain blur the importer understands', () => {
    const circle = node(project, 'blurred')
    expect(circle.fill).toMatchObject({
      kind: 'linear-gradient',
      // in the circle's own coordinates, its centre being 150 60
      from: { x: -20, y: -60 },
      to: { x: 20, y: -60 },
    })
    // a plain Gaussian blur is the layer's own (docs/spec/svg-effects.md, Filters)
    expect(circle.blur).toBe(1.5)
    expect(circle.attrs).not.toHaveProperty('filter')
    expect(circle.attrs).not.toHaveProperty('fill')
  })

  it('preserves unmodelled rendering elements as foreign nodes', () => {
    const use = node(project, 'reused')
    const text = node(project, 'lines')
    expect(use.type).toBe('foreign')
    expect(text.type).toBe('foreign')
    if (use.type !== 'foreign' || text.type !== 'foreign') throw new Error('Expected foreign nodes')
    expect(use.tag).toBe('use')
    expect(text.tag).toBe('text')
    expect(use.markup).toContain('xlink:href="#special"')
    expect(text.markup).toContain('<tspan x="0" y="16">Line 2</tspan>')
    expect(use.bbox).toBeNull()
    expect(text.bbox).toBeNull()
    expect(warningMessages.some((message) => message.key === 'io.svg.foreignPreserved')).toBe(true)
  })

  it('measures foreign bounding boxes with the injected measurer', () => {
    const measured = importSvg(fixture, {
      measureBBox: () => ({ x: 1, y: 2, width: 3, height: 4 }),
    })
    const use = node(measured.project, 'reused')
    if (use.type !== 'foreign') throw new Error('Expected a foreign node')
    expect(use.bbox).toEqual({ x: 1, y: 2, width: 3, height: 4 })
  })

  it('imports display:none as a hidden layer', () => {
    const hidden = node(project, 'faded')
    expect(hidden.visible).toBe(false)
    expect(hidden.attrs).not.toHaveProperty('display')
    expect(hidden.fill).toEqual({ kind: 'solid', color: '#00ff00' })
  })

  it('preserves head elements verbatim and re-emits the unsupported CSS', () => {
    expect(headEntry(project, 'namedview')).toContain('inkscape:zoom="2.5"')
    expect(headEntry(project, '<title')).toContain('Inkscape sample')
    expect(headEntry(project, 'metadata')).toContain('rdf:RDF')
    const style = headEntry(project, '<style')
    expect(style).not.toContain('g > path')
    expect(style).toContain('@media (max-width: 100px){.cls-1{fill:#00ffff}}')
    expect(style).not.toContain('.cls-1{fill:#ff0000')
    expect(style).not.toContain('#special')
    expect(warningMessages.some((message) => message.key === 'io.svg.cssUnsupported')).toBe(true)
  })

  it('collects definitions, hoisting the ones found outside <defs>', () => {
    const defs = project.preserved?.defs ?? ''
    expect(defs).toContain('id="clipA"')
    expect(defs).not.toContain('id="blurA"')
    expect(defs).toContain('id="strayGrad"')
    expect(defs).not.toContain('id="gradA"')
    expect(defs).not.toContain('<style')
    expect(warningMessages.some((message) => message.key === 'io.svg.definitionHoisted')).toBe(true)
  })

  it('round-trips Inkscape declarations that cannot become attributes', () => {
    const source =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
      `<rect id="ink" width="10" height="10"` +
      ` style="fill:#ff0000;-inkscape-font-specification:'sans-serif, Normal';-inkscape-stroke:none"/></svg>`
    const first = importSvg(source)
    const exported = exportStaticSvg(first.project)

    expect(
      new DOMParser().parseFromString(exported, 'image/svg+xml').querySelector('parsererror'),
    ).toBeNull()
    expect(exported).toContain(
      `style="-inkscape-font-specification:&#39;sans-serif, Normal&#39;;-inkscape-stroke:none"`,
    )

    const second = importSvg(exported)
    expect(second.project.nodes.ink.attrs?.style).toBe(
      "-inkscape-font-specification:'sans-serif, Normal';-inkscape-stroke:none",
    )
    expect(forest(second.project)).toEqual(forest(first.project))
  })

  it('re-emits consumed stylesheet declarations on a foreign element', () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">' +
      '<style>.a{fill:red} use{stroke:blue}</style><use class="a" xlink:href="#x"/></svg>'
    const first = importSvg(source)
    const exported = exportStaticSvg(first.project)

    expect(exported).toContain('<use')
    expect(exported).toContain('fill="red"')
    expect(exported).toContain('stroke="blue"')
    expect(exported).toContain('class="a"')

    const second = importSvg(exported)
    expect(forest(second.project)).toEqual(forest(first.project))
  })

  it('keeps scripts and href animations out of the export', () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
      '<g><h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script></g>' +
      '<a href="#x"><set attributeName="href" to="javascript:alert(4)"/><rect width="2" height="2"/></a>' +
      '</svg>'
    const { project, warningMessages } = importSvg(source)
    const exported = exportStaticSvg(project)

    expect(exported).not.toContain('alert(1)')
    expect(exported).not.toContain('javascript:')
    expect(exported).not.toContain('<set')
    expect(exported).toContain('<rect width="2" height="2"/>')
    expect(warningMessages.some((message) => message.key === 'io.svg.scriptStripped')).toBe(true)
  })

  it('exports the preserved parts and re-imports into the same tree', () => {
    const svg = exportStaticSvg(project)
    expect(svg).toContain('xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"')
    expect(svg).toContain('inkscape:version="1.3 (0e150ed6c4, 2023-07-21)"')
    expect(svg).toContain('sodipodi:namedview')
    expect(svg).toContain('id="clipA"')
    expect(svg).not.toContain('g > path')
    expect(svg).toContain('@media (max-width: 100px){.cls-1{fill:#00ffff}}')
    expect(svg).toContain('<use')
    expect(svg).toContain('display="none"')

    const second = importSvg(svg)
    expect(forest(second.project)).toEqual(forest(project))
    expect(second.project.preserved).toEqual(project.preserved)
  })
})

describe('radial gradient round-trip', () => {
  it('a radial gradient round-trips through export and import', () => {
    const source = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
        <defs>
          <radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="40" cy="30" r="35.5" fx="30" fy="20">
            <stop offset="0" stop-color="#fff" />
            <stop offset=".6" stop-color="#ffcc00" stop-opacity=".8" />
            <stop offset="1" stop-color="#ff6600" />
          </radialGradient>
          <radialGradient id="plain"><stop offset="0" stop-color="#000" /><stop offset="1" stop-color="#fff" /></radialGradient>
        </defs>
        <circle id="sun" cx="50" cy="40" r="30" fill="url(#glow)" stroke="url(#plain)" stroke-width="4" />
      </svg>`
    const first = importSvg(source).project
    expect(first.nodes.sun!.fill.kind).toBe('radial-gradient')
    const second = importSvg(exportStaticSvg(first)).project
    expect(second.nodes.sun!.fill).toEqual(first.nodes.sun!.fill)
    expect(second.nodes.sun!.stroke).toEqual(first.nodes.sun!.stroke)
    expect(second.nodes.sun!.transform).toEqual(first.nodes.sun!.transform)
  })
})

describe('kept SMIL on a shape', () => {
  it("an animated coordinate stays the shape's own, so the animation moves it where it did", () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100">' +
        '<circle id="dot" cx="250" cy="50" r="10"><animate attributeName="cx" values="250;350;250" dur="2s" repeatCount="indefinite"/></circle>' +
        '<rect id="bar" x="20" y="10" width="10" height="10"><animate attributeName="y" values="10;60;10" dur="1s" repeatCount="indefinite"/></rect></svg>',
    )
    const saved = exportStaticSvg(project)
    expect(saved).toMatch(/<circle[^>]* cx="250" cy="50"/)
    expect(saved).toMatch(/<rect[^>]* x="20" y="10"/)
    expect(saved).not.toContain('translate(')
  })

  it('a kept animateTransform still acts on a transform of its own', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100">' +
        '<rect id="spin" transform="translate(20 10)" width="10" height="10"><animateTransform attributeName="transform" type="rotate" additive="sum" from="0" to="360" dur="1s"/></rect></svg>',
    )
    expect(exportStaticSvg(project)).toContain('translate(20 10)')
  })
})
