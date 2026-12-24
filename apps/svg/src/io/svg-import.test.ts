// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { bone, boneTrack, group, makeProject, rect } from '../bones/testing'
import { applyMatrix, getNodeWorldMatrix } from '../model/geometry'
import { exportAnimatedSvg } from './animated-svg-export'
import { exportStaticSvg } from './svg-export'
import { importSvg } from './svg-import'

describe('a stroke the model cannot paint', () => {
  it('a kept url() stroke exports its paint as written and its parts from the model', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><pattern id="dots" width="4" height="4"><circle r="1"/></pattern></defs>' +
        '<rect id="wide" width="10" height="10" stroke="url(#dots)" stroke-width="4"/>' +
        '<g id="outer" stroke="url(#dots)"><rect id="kid" width="5" height="5" stroke-width="5"/></g>' +
        '<rect id="share" width="10" height="10" stroke="url(#dots)" stroke-width="10%"/>' +
        '<g id="dashed" stroke="url(#dots)" stroke-dasharray="8 4"><rect id="solid" width="5" height="5" stroke="url(#dots)" stroke-dasharray="none"/></g></svg>',
    )
    const markup = exportStaticSvg(project)
    const tag = (id: string) => new RegExp(`<(?:rect|g)[^>]*id="${id}"[^>]*>`).exec(markup)![0]
    // the kept paint is written as it came, from attrs; a layer's own kept paint has a
    // modelled stroke (paint none) whose parts are written as any stroke's (svg-editor.md,
    // Kept paints), a percentage width of the viewport's diagonal; an inherited kept paint
    // is the child's own (Kept paints, Inheritance)
    expect(['wide', 'outer', 'kid', 'share', 'dashed', 'solid'].map(tag)).toEqual([
      '<rect fill="#000000" stroke="url(#dots)" stroke-width="4" width="10" height="10" id="wide"/>',
      '<g fill="#000000" stroke="url(#dots)" id="outer">',
      '<rect fill="#000000" stroke="url(#dots)" stroke-width="5" stroke-linecap="butt" stroke-linejoin="miter" stroke-dasharray="none" stroke-dashoffset="0" width="5" height="5" id="kid"/>',
      '<rect fill="#000000" stroke="url(#dots)" stroke-width="20" width="10" height="10" id="share"/>',
      '<g fill="#000000" stroke="url(#dots)" stroke-dasharray="8 4" id="dashed">',
      // its own "none" stays solid under the dashed group, as the other parts do
      '<rect fill="#000000" stroke="url(#dots)" stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter" stroke-dasharray="none" stroke-dashoffset="0" width="5" height="5" id="solid"/>',
    ])
  })
})

describe('importSvg', () => {
  it('imports supported geometry, groups, transforms, presentation attributes, and inline styles', () => {
    const { project, warnings } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" data-name="Fixture">
        <defs>
          <linearGradient id="shine" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0">
            <stop offset="0%" stop-color="#f00" />
            <stop offset="100%" style="stop-color: rgb(0, 0, 255); stop-opacity: .5" />
          </linearGradient>
        </defs>
        <g id="shapes" data-name="Shape group" transform="translate(10 20) rotate(30)" fill="#abc">
          <rect id="card" x="5" y="6" width="80" height="40" rx="4"
            style="fill: url(#shine); stroke: #123456; stroke-width: 3; opacity: .8; stroke-linecap: round; stroke-linejoin: bevel; stroke-dasharray: 8 4; stroke-dashoffset: 2" />
          <ellipse id="oval" cx="50" cy="40" rx="12" ry="8" />
          <circle id="dot" cx="90" cy="40" r="6" />
          <line id="rule" x1="3" y1="4" x2="23" y2="14" stroke="red" />
          <polygon id="closed" points="0,0 20,0 10,12" />
          <polyline id="open" points="0 0, 4 8, 12 3" fill="none" stroke="#000" />
          <path id="curve" d="M0 0 C10 0 10 20 20 20" />
          <text id="label" x="12" y="34" font-family="Inter" font-size="18" font-weight="700" text-anchor="middle">Hello &amp; SVG</text>
          <image id="photo" x="2" y="3" width="24" height="16" href="data:image/png;base64,abc" />
        </g>
      </svg>
    `)

    expect(project.name).toBe('Fixture')
    expect(project.width).toBe(320)
    expect(project.height).toBe(180)
    expect(project.rootIds).toEqual(['shapes'])
    expect(project.nodes.shapes).toMatchObject({
      type: 'group',
      name: 'Shape group',
      transform: { x: 10, y: 20, rotation: 30, scaleX: 1, scaleY: 1 },
    })

    const group = project.nodes.shapes
    expect(group.type).toBe('group')
    if (group.type !== 'group') throw new Error('Expected group')
    expect(group.children).toEqual([
      'card',
      'oval',
      'dot',
      'rule',
      'closed',
      'open',
      'curve',
      'label',
      'photo',
    ])
    expect(project.nodes.card).toMatchObject({
      type: 'rect',
      width: 80,
      height: 40,
      rx: 4,
      opacity: 0.8,
      // in the card's own coordinates, its x and y being 5 6
      fill: { kind: 'linear-gradient', from: { x: -5, y: -6 }, to: { x: 95, y: -6 } },
      stroke: {
        paint: { kind: 'solid', color: '#123456' },
        width: 3,
        cap: 'round',
        join: 'bevel',
        dash: [8, 4],
        dashOffset: 2,
      },
    })
    expect(project.nodes.oval).toMatchObject({
      type: 'ellipse',
      rx: 12,
      ry: 8,
      transform: { x: 50, y: 40 },
    })
    expect(project.nodes.dot).toMatchObject({
      type: 'ellipse',
      rx: 6,
      ry: 6,
      transform: { x: 90, y: 40 },
    })
    expect(project.nodes.rule).toMatchObject({
      type: 'line',
      x2: 20,
      y2: 10,
      transform: { x: 3, y: 4 },
    })
    expect(project.nodes.closed).toMatchObject({ type: 'polygon', closed: true })
    expect(project.nodes.open).toMatchObject({ type: 'polygon', closed: false })
    expect(project.nodes.curve).toMatchObject({ type: 'path', d: 'M0 0 C10 0 10 20 20 20' })
    expect(project.nodes.label).toMatchObject({
      type: 'text',
      text: 'Hello & SVG',
      fontFamily: 'Inter',
      fontSize: 18,
      fontWeight: 700,
      textAnchor: 'middle',
      transform: { x: 12, y: 34 },
    })
    expect(project.nodes.photo).toMatchObject({
      type: 'image',
      width: 24,
      height: 16,
      transform: { x: 2, y: 3 },
    })
    expect(warnings).toEqual([])
  })

  it('width and height in physical units become CSS px when there is no viewBox', () => {
    const size = (width: string, height: string) => {
      const { project, warnings } = importSvg(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="4" height="4" /></svg>`,
      )
      expect(warnings, `${width} ${height}`).toEqual([])
      return [project.width, project.height]
    }
    const near = (got: number[], want: number[]) =>
      got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 2))
    near(size('1in', '2in'), [96, 192])
    near(size('2.54cm', '5.08cm'), [96, 192])
    near(size('100mm', '50mm'), [377.95, 188.98])
    near(size('72pt', '36pt'), [96, 48])
    near(size('6pc', '3pc'), [96, 48])
    near(size('800mm', '600MM'), [3023.62, 2267.72])
    near(size('640px', '360'), [640, 360])
    // the content keeps its user units: the rect is still 4 px wide
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm"><rect id="r" width="4" height="4" /></svg>',
    )
    const rect = project.nodes[project.rootIds[0]!] as { width?: number }
    expect(rect.width).toBe(4)
    // a viewBox wins: its size is the artboard's
    const boxed = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100" />',
    )
    expect([boxed.project.width, boxed.project.height]).toEqual([200, 100])
  })

  it('falls back to width and height and keeps what it cannot map', () => {
    const { project, warnings } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" width="640px" height="360px">
        <rect width="20" height="10" transform="matrix(1 0.2 0 1 4 5)" mystery="yes" style="fill: blue; filter: blur(2px)" />
        <metadata>kept</metadata>
      </svg>
    `)
    expect(project.width).toBe(640)
    expect(project.height).toBe(360)
    expect(project.rootIds).toHaveLength(1)

    const rect = project.nodes[project.rootIds[0]]
    expect(rect.attrs).toEqual({ mystery: 'yes', filter: 'blur(2px)' })
    expect(rect.fill).toEqual({ kind: 'solid', color: '#0000ff' })
    expect(rect.transform.rotation).toBeCloseTo(11.3099, 3)
    expect(project.preserved?.head).toEqual(['<metadata>kept</metadata>'])
    expect(warnings).toEqual([])
  })

  it('turns unmodelled elements and complex text into foreign layers', () => {
    const { project, warningMessages } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <switch id="alt"><rect width="4" height="4" /></switch>
        <text id="simple" x="1" y="2">plain <tspan>and span</tspan></text>
        <text id="rich" x="1" y="2"><tspan x="0" y="0">a</tspan></text>
      </svg>
    `)
    expect(project.nodes.alt.type).toBe('foreign')
    expect(project.nodes.rich.type).toBe('foreign')
    expect(project.nodes.simple).toMatchObject({ type: 'text', text: 'plain and span' })
    expect(warningMessages).toContainEqual({ key: 'io.svg.foreignPreserved', vars: { count: 2 } })
  })

  it('keeps a paint it cannot map in attrs and leaves the model paint neutral', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs>
          <radialGradient id="rad" spreadMethod="reflect"><stop offset="0" stop-color="#fff" /></radialGradient>
        </defs>
        <rect id="ball" width="10" height="10" fill="url(#rad)" />
      </svg>
    `)
    expect(project.nodes.ball.fill).toEqual({ kind: 'none' })
    expect(project.nodes.ball.attrs).toEqual({ id: 'ball', fill: 'url(#rad)' })
    expect(project.preserved?.defs).toContain('<radialGradient id="rad" spreadMethod="reflect">')
  })

  it('a radial gradient imports from userSpaceOnUse and objectBoundingBox', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
        <defs>
          <radialGradient id="user" gradientUnits="userSpaceOnUse" cx="30" cy="40" r="25" fx="20" fy="35">
            <stop offset="0" stop-color="#fff" />
            <stop offset="1" stop-color="#00f" stop-opacity=".5" />
          </radialGradient>
          <radialGradient id="box"><stop offset="0" stop-color="#f00" /><stop offset="1" stop-color="#0f0" /></radialGradient>
          <radialGradient id="corner" cx="0" cy="0" r="1" fx="0.5" fy="0.5"><stop offset="0" stop-color="#f00" /></radialGradient>
        </defs>
        <rect id="a" width="60" height="80" fill="url(#user)" />
        <rect id="b" x="10" y="20" width="80" height="40" fill="url(#box)" stroke="url(#corner)" />
      </svg>
    `)
    expect(project.nodes.a.fill).toEqual({
      kind: 'radial-gradient',
      center: { x: 30, y: 40 },
      radius: 25,
      focal: { x: 20, y: 35 },
      stops: [
        { offset: 0, color: '#ffffff', opacity: 1 },
        { offset: 1, color: '#0000ff', opacity: 0.5 },
      ],
    })
    // in the shape's own box (the rect's x, y is its position): defaults 50 %, the radius
    // on the box's longer side, the focal point on the centre
    expect(project.nodes.b.fill).toEqual({
      kind: 'radial-gradient',
      center: { x: 40, y: 20 },
      radius: 40,
      stops: [
        { offset: 0, color: '#ff0000', opacity: 1 },
        { offset: 1, color: '#00ff00', opacity: 1 },
      ],
    })
    expect(project.nodes.b.stroke?.paint).toMatchObject({
      kind: 'radial-gradient',
      center: { x: 0, y: 0 },
      radius: 80,
      focal: { x: 40, y: 20 },
    })
    expect(project.nodes.b.attrs).toEqual({ id: 'b' })
    expect(project.preserved?.defs ?? '').not.toContain('radialGradient')
  })

  it('a radial gradient with a gradientTransform or href keeps the original fill', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
        <defs>
          <radialGradient id="base"><stop offset="0" stop-color="#fff" /></radialGradient>
          <radialGradient id="turned" gradientTransform="scale(2 1)"><stop offset="0" stop-color="#fff" /></radialGradient>
          <radialGradient id="linked" xlink:href="#base" cx="10" />
        </defs>
        <rect id="one" width="10" height="10" fill="url(#turned)" />
        <rect id="two" width="10" height="10" fill="url(#linked)" />
      </svg>
    `)
    for (const id of ['one', 'two']) expect(project.nodes[id].fill).toEqual({ kind: 'none' })
    expect(project.nodes.one.attrs).toEqual({ id: 'one', fill: 'url(#turned)' })
    expect(project.nodes.two.attrs).toEqual({ id: 'two', fill: 'url(#linked)' })
    expect(project.preserved?.defs).toContain('gradientTransform="scale(2 1)"')
    expect(project.preserved?.defs).toContain('id="linked"')
  })

  it('strips scripts and event handlers from everything it renders', () => {
    const { project, warningMessages } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
        <script>alert('root')</script>
        <defs>
          <clipPath id="clip" onload="alert('defs')"><rect width="10" height="10" /></clipPath>
        </defs>
        <style>#plain{onclick:alert('css')}</style>
        <g>
          <a xlink:href="javascript:alert('link')" onclick="alert('click')"><rect width="5" height="5" /></a>
          <rect id="plain" width="4" height="4" onmouseover="alert('hover')" />
          <foreignObject id="embed" width="10" height="10">
            <div xmlns="http://www.w3.org/1999/xhtml" onmouseenter="alert('html')">
              <script>alert('html script')</script>
            </div>
          </foreignObject>
        </g>
      </svg>
    `)

    const foreign = Object.values(project.nodes).find((node) => node.type === 'foreign')
    expect(foreign?.type === 'foreign' && foreign.markup).not.toContain('javascript:')
    expect(foreign?.type === 'foreign' && foreign.markup).not.toContain('onclick')
    const embedded = project.nodes.embed
    expect(embedded.type === 'foreign' && embedded.markup).not.toContain('<script')
    expect(embedded.type === 'foreign' && embedded.markup).not.toContain('onmouseenter')
    expect(project.preserved?.defs).not.toContain('onload')
    expect(project.nodes.plain.attrs).toEqual({ id: 'plain' })
    // preserved.head is never rendered, so the script survives untouched there.
    expect(project.preserved?.head.join('')).toContain("<script>alert('root')</script>")
    expect(
      warningMessages.filter((message) => message.key === 'io.svg.scriptStripped'),
    ).toHaveLength(1)
  })

  it('keeps declarations that cannot be attributes in a style remainder', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <rect id="ink" width="10" height="10"
          style="fill:#ff0000;-inkscape-font-specification:'sans-serif, Normal';-inkscape-stroke:none;paint-order:stroke" />
      </svg>
    `)
    expect(project.nodes.ink.fill).toEqual({ kind: 'solid', color: '#ff0000' })
    expect(project.nodes.ink.attrs).toEqual({
      id: 'ink',
      'paint-order': 'stroke',
      style: "-inkscape-font-specification:'sans-serif, Normal';-inkscape-stroke:none",
    })
  })

  it('never lets geometry declarations reach attrs', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <style>rect{width:50;height:60} path{d:path("M0 0")}</style>
        <rect id="boxed" width="10" height="10" style="transform:rotate(45deg);x:4" />
        <path id="line" d="M0 0 L1 1" />
      </svg>
    `)
    expect(project.nodes.boxed).toMatchObject({ type: 'rect', width: 10, height: 10 })
    expect(project.nodes.boxed.attrs).toEqual({ id: 'boxed' })
    expect(project.nodes.line).toMatchObject({ type: 'path', d: 'M0 0 L1 1' })
    expect(project.nodes.line.attrs).toEqual({ id: 'line' })
  })

  it('preserves paints the model cannot represent and a differing ry', () => {
    const { project, warnings } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <rect id="chip" width="10" height="10" rx="6" ry="3" fill="currentColor" stroke="context-stroke" />
      </svg>
    `)
    expect(project.nodes.chip.fill).toEqual({ kind: 'none' })
    // a kept stroke is still a stroke (docs/spec/svg-editor.md, Kept paints)
    expect(project.nodes.chip.stroke).toMatchObject({ paint: { kind: 'none' }, width: 1 })
    expect(project.nodes.chip.attrs).toEqual({
      id: 'chip',
      fill: 'currentColor',
      stroke: 'context-stroke',
    })
    expect(project.nodes.chip).toMatchObject({ rx: 6, ry: 3 })
    expect(warnings).toEqual([])
  })

  it('leaves a stylesheet inside a foreignObject with its foreign markup', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <foreignObject id="embed" width="10" height="10"><style>p{color:red}</style></foreignObject>
      </svg>
    `)
    const node = project.nodes.embed
    expect(node.type).toBe('foreign')
    expect(node.type === 'foreign' && node.markup).toContain('<style>p{color:red}</style>')
    expect(project.preserved?.head.join('')).not.toContain('<style')
  })

  it('does not re-emit the root transform it baked into the layers', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" transform="translate(5 5)">
        <rect id="moved" width="10" height="10" />
      </svg>
    `)
    expect(project.nodes.moved.transform).toMatchObject({ x: 5, y: 5 })
    expect(project.preserved?.rootAttributes).not.toHaveProperty('transform')
  })

  it('bakes matched stylesheet rules into a foreign element and its descendants', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
        <style>.a{fill:red} use{stroke:blue} tspan.big{font-size:40px}</style>
        <use id="ref" class="a" xlink:href="#x" />
        <text id="rich" x="0" y="0"><tspan x="0" y="0" class="big">Big</tspan></text>
      </svg>
    `)
    const use = project.nodes.ref
    expect(use.type).toBe('foreign')
    expect(use.type === 'foreign' && use.markup).toContain('fill="red"')
    expect(use.type === 'foreign' && use.markup).toContain('stroke="blue"')
    expect(use.type === 'foreign' && use.markup).toContain('class="a"')

    const text = project.nodes.rich
    expect(text.type).toBe('foreign')
    expect(text.type === 'foreign' && text.markup).toContain('font-size="40px"')
  })

  it('lets an inline style on a foreign element win over a matching rule', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <style>.a{fill:red;-inkscape-stroke:none}</style>
        <use id="ref" class="a" href="#x" style="fill:green" />
      </svg>
    `)
    const use = project.nodes.ref
    expect(use.type).toBe('foreign')
    if (use.type !== 'foreign') throw new Error('Expected a foreign node')
    expect(use.markup).not.toContain('fill="red"')
    // a declaration that is no attribute stays in the kept rule (Import safety)
    expect(use.markup).toContain('style="fill:green"')
  })

  it('drops a script in any namespace instead of preserving it as a foreign node', () => {
    const { project, warningMessages } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <g id="wrap"><h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script></g>
      </svg>
    `)
    expect(Object.values(project.nodes).some((node) => node.type === 'foreign')).toBe(false)
    const group = project.nodes.wrap
    expect(group.type === 'group' && group.children).toEqual([])
    expect(group.preservedChildren).toBeUndefined()
    expect(
      warningMessages.filter((message) => message.key === 'io.svg.scriptStripped'),
    ).toHaveLength(1)
    expect(warningMessages.some((message) => message.key === 'io.svg.foreignPreserved')).toBe(false)
  })

  it('strips SMIL animations that rewrite href or animate to a javascript: value', () => {
    const { project, warningMessages } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <a id="link" href="#x">
          <set attributeName="href" to="javascript:alert(4)" />
          <animate attributeName="opacity" to="0" />
          <rect width="2" height="2" />
        </a>
        <rect id="plain" width="4" height="4">
          <set attributeName="xlink:href" to="javascript:alert(5)" />
          <animate attributeName="fill" values="java\nscript:alert(6)" />
          <title>Kept</title>
        </rect>
      </svg>
    `)
    const link = project.nodes.link
    expect(link.type).toBe('foreign')
    if (link.type !== 'foreign') throw new Error('Expected a foreign node')
    expect(link.markup).not.toContain('javascript:')
    expect(link.markup).not.toContain('<set')
    expect(link.markup).toContain('<animate attributeName="opacity" to="0"/>')

    const rect = project.nodes.plain
    expect(rect.preservedChildren).toBe('<title>Kept</title>')
    expect(warningMessages.some((message) => message.key === 'io.svg.scriptStripped')).toBe(true)
  })

  it('warns once about a root-level script it keeps in the document header', () => {
    const { project, warningMessages } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <script>alert('one')</script>
        <script>alert('two')</script>
        <rect width="4" height="4" />
      </svg>
    `)
    expect(project.preserved?.head.join('')).toContain("alert('one')")
    expect(
      warningMessages.filter((message) => message.key === 'io.svg.scriptPreserved'),
    ).toHaveLength(1)
    expect(warningMessages.some((message) => message.key === 'io.svg.scriptStripped')).toBe(false)
  })

  it('measures every foreign element with the stylesheet already baked in', () => {
    // Each call records what the whole document looks like at that moment: the styles
    // must be baked before the first measurement, not while each element is reached.
    const measured: Array<Array<string | null>> = []
    importSvg(
      `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <style>.a{stroke:blue}</style>
        <use id="one" class="a" href="#x" />
        <g><use id="two" class="a" href="#y" /></g>
      </svg>
    `,
      {
        measureBBox: (_markup, element) => {
          const document = element?.ownerDocument
          measured.push(
            ['one', 'two'].map(
              (id) => document?.querySelector(`[id="${id}"]`)?.getAttribute('stroke') ?? null,
            ),
          )
          return null
        },
      },
    )
    expect(measured).toEqual([
      ['blue', 'blue'],
      ['blue', 'blue'],
    ])
  })

  it('resolves stylesheet declarations on a modelled element exactly like attributes', () => {
    const styled = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <style>.c{fill:#00ff00;fill-opacity:.25;display:none;-inkscape-stroke:none}</style>
        <rect id="boxed" class="c" width="10" height="10" />
      </svg>
    `)
    const plain = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <rect id="boxed" class="c" width="10" height="10"
          fill="#00ff00" fill-opacity=".25" display="none" />
      </svg>
    `)
    // `-inkscape-stroke` is no attribute: it stays in the kept rule (Import safety)
    expect(styled.project.nodes.boxed).toEqual(plain.project.nodes.boxed)
    expect(styled.project.nodes.boxed.attrs).toEqual({
      id: 'boxed',
      class: 'c',
      'fill-opacity': '.25',
    })
    expect(styled.project.nodes.boxed.visible).toBe(false)
  })

  it('leaves the markup inside a foreignObject to its own stylesheet', () => {
    const { project } = importSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <style>.inner{fill:red} rect{stroke:blue}</style>
        <foreignObject id="embed" width="10" height="10">
          <div xmlns="http://www.w3.org/1999/xhtml">
            <svg xmlns="http://www.w3.org/2000/svg"><rect class="inner" width="1" height="1" /></svg>
          </div>
        </foreignObject>
      </svg>
    `)
    const node = project.nodes.embed
    expect(node.type).toBe('foreign')
    if (node.type !== 'foreign') throw new Error('Expected a foreign node')
    expect(node.markup).not.toContain('fill="red"')
    expect(node.markup).not.toContain('stroke="blue"')
    expect(node.markup).toContain('<rect class="inner" width="1" height="1"/>')
  })

  it('rejects malformed SVG with a friendly error', () => {
    expect(() => importSvg('<svg><rect></svg>')).toThrow(/Unable to import SVG/)
  })

  it('bone wrapper groups are dropped when a file is imported without its metadata', () => {
    const project = makeProject({
      bones: [bone('hip', null, 100, 100, 15, 0), bone('thigh', 'hip', 0, 0, 90, 50)],
      nodes: [
        rect('torso', { x: 80, y: 60 }, 'hip'),
        rect('loose', { x: 10, y: 10 }),
        group('legGroup', ['thighPart'], { x: 5, y: 7, rotation: 10 }, 'hip'),
        rect('thighPart', { x: 90, y: 100, rotation: 20 }, 'thigh'),
      ],
      rootIds: ['torso', 'loose', 'legGroup'],
      tracks: [
        boneTrack('hip', 'rotation', [
          [0, 15],
          [1000, 40],
        ]),
      ],
    })
    const svg = exportAnimatedSvg(project, { loop: true })
    expect(svg).toContain('data-gladoffice-bone')

    const imported = importSvg(svg).project
    const byName = (name: string) =>
      Object.values(imported.nodes).find((node) => node.name === name)!
    // only the document's own nodes: no group per wrapper
    expect(
      Object.values(imported.nodes)
        .map((node) => node.name)
        .sort(),
    ).toEqual(['legGroup', 'loose', 'thighPart', 'torso'].sort())
    expect(imported.rootIds.map((id) => imported.nodes[id].name)).toEqual([
      'torso',
      'loose',
      'legGroup',
    ])
    const legGroup = byName('legGroup')
    expect(legGroup.type === 'group' && legGroup.children).toEqual([byName('thighPart').id])
    // the artwork looks as in the setup pose
    for (const name of ['torso', 'loose', 'legGroup', 'thighPart']) {
      const source = getNodeWorldMatrix(project, name)
      const opened = getNodeWorldMatrix(imported, byName(name).id)
      for (const point of [
        { x: 0, y: 0 },
        { x: 40, y: 20 },
      ]) {
        expect(applyMatrix(opened, point).x).toBeCloseTo(applyMatrix(source, point).x, 4)
        expect(applyMatrix(opened, point).y).toBeCloseTo(applyMatrix(source, point).y, 4)
      }
    }
  })
})

describe('lengths in percent', () => {
  it("a shape sized in percent keeps the viewport's size", () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">' +
        '<rect id="bg" width="100%" height="100%" fill="#fff"/>' +
        '<circle id="dot" cx="50%" cy="50%" r="10%"/>' +
        '<line id="rule" x1="0" y1="50%" x2="100%" y2="50%" stroke="#000"/>' +
        '<image id="photo" width="50%" height="100%" href="data:image/png;base64,AA=="/></svg>',
    )
    const byName = (name: string) => Object.values(project.nodes).find((node) => node.name === name)
    expect(byName('bg')).toMatchObject({ type: 'rect', width: 400, height: 200 })
    const dot = byName('dot')
    expect(dot).toMatchObject({ type: 'ellipse', transform: { x: 200, y: 100 } })
    expect(dot?.type === 'ellipse' && dot.rx).toBeCloseTo(Math.sqrt((400 ** 2 + 200 ** 2) / 2) / 10)
    expect(byName('rule')).toMatchObject({ type: 'line', x2: 400, y2: 0, transform: { y: 100 } })
    expect(byName('photo')).toMatchObject({ type: 'image', width: 200, height: 200 })
  })
})

describe('text units', () => {
  const texts = (body: string) =>
    Object.values(
      importSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200">${body}</svg>`)
        .project.nodes,
    ).filter((node) => node.type === 'text')

  it('text sizes and places read their units', () => {
    const sizes = texts(
      '<g font-size="20"><text font-size="150%">a</text><text font-size="2em">b</text>' +
        '<text style="font-size:18pt">c</text><text font-size="1rem">d</text>' +
        '<text font-size="24">e</text><text font-size="larger">f</text></g>',
    )
    expect(sizes.map((node) => node.fontSize)).toEqual([30, 40, 24, 16, 24, 20])
    const places = texts(
      '<text x="50%" y="25%">a</text><text font-size="20" x="2em" y="1in">b</text>' +
        '<text x="5 20 40" y="7,9">c</text><text x="12px">d</text>',
    )
    expect(places.map(({ transform: { x, y } }) => [x, y])).toEqual([
      [200, 50],
      [40, 96],
      [5, 7],
      [12, 0],
    ])
  })

  it('an opacity in percent is read as one', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><defs><linearGradient id="g"><stop stop-color="red" stop-opacity="50%"/><stop offset="1" stop-color="red" stop-opacity=".25"/></linearGradient></defs>' +
        '<rect width="9" height="9" fill="url(#g)" style="opacity: 40%"/><rect width="9" height="9" opacity="0.3"/></svg>',
    )
    const [first, second] = project.rootIds.map((id) => project.nodes[id]!)
    expect(first?.opacity).toBe(0.4)
    expect(second?.opacity).toBe(0.3)
    expect(first?.fill).toMatchObject({ stops: [{ opacity: 0.5 }, { opacity: 0.25 }] })
  })
})
