import { describe, expect, it } from 'vitest'
import { importSvg } from './svg-import'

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
    expect(group.children).toEqual(['card', 'oval', 'dot', 'rule', 'closed', 'open', 'curve', 'label', 'photo'])
    expect(project.nodes.card).toMatchObject({
      type: 'rect', width: 80, height: 40, rx: 4, opacity: 0.8,
      fill: { kind: 'linear-gradient', from: { x: 0, y: 0 }, to: { x: 100, y: 0 } },
      stroke: { paint: { kind: 'solid', color: '#123456' }, width: 3, cap: 'round', join: 'bevel', dash: [8, 4], dashOffset: 2 },
    })
    expect(project.nodes.oval).toMatchObject({ type: 'ellipse', rx: 12, ry: 8, transform: { x: 50, y: 40 } })
    expect(project.nodes.dot).toMatchObject({ type: 'ellipse', rx: 6, ry: 6, transform: { x: 90, y: 40 } })
    expect(project.nodes.rule).toMatchObject({ type: 'line', x2: 20, y2: 10, transform: { x: 3, y: 4 } })
    expect(project.nodes.closed).toMatchObject({ type: 'polygon', closed: true })
    expect(project.nodes.open).toMatchObject({ type: 'polygon', closed: false })
    expect(project.nodes.curve).toMatchObject({ type: 'path', d: 'M0 0 C10 0 10 20 20 20' })
    expect(project.nodes.label).toMatchObject({
      type: 'text', text: 'Hello & SVG', fontFamily: 'Inter', fontSize: 18,
      fontWeight: 700, textAnchor: 'middle', transform: { x: 12, y: 34 },
    })
    expect(project.nodes.photo).toMatchObject({ type: 'image', width: 24, height: 16, transform: { x: 2, y: 3 } })
    expect(warnings).toEqual([])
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
          <radialGradient id="rad"><stop offset="0" stop-color="#fff" /></radialGradient>
        </defs>
        <rect id="ball" width="10" height="10" fill="url(#rad)" />
      </svg>
    `)
    expect(project.nodes.ball.fill).toEqual({ kind: 'none' })
    expect(project.nodes.ball.attrs).toEqual({ id: 'ball', fill: 'url(#rad)' })
    expect(project.preserved?.defs).toContain('<radialGradient id="rad">')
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
        </g>
      </svg>
    `)

    const foreign = Object.values(project.nodes).find((node) => node.type === 'foreign')
    expect(foreign?.type === 'foreign' && foreign.markup).not.toContain('javascript:')
    expect(foreign?.type === 'foreign' && foreign.markup).not.toContain('onclick')
    expect(project.preserved?.defs).not.toContain('onload')
    expect(project.nodes.plain.attrs).toEqual({ id: 'plain' })
    // preserved.head is never rendered, so the script survives untouched there.
    expect(project.preserved?.head.join('')).toContain("<script>alert('root')</script>")
    expect(warningMessages.filter((message) => message.key === 'io.svg.scriptStripped')).toHaveLength(1)
  })

  it('rejects malformed SVG with a friendly error', () => {
    expect(() => importSvg('<svg><rect></svg>')).toThrow(/Unable to import SVG/)
  })
})
