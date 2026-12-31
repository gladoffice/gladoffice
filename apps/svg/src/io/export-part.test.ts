// SPDX-License-Identifier: Apache-2.0
// Export of a part (docs/spec/svg-editor.md, Export of a part and Artboards).
import { describe, expect, it } from 'vitest'
import { makeProject } from '../bones/testing'
import { artboardsOf } from '../model/artboards'
import { NO_BACKGROUND } from '../model/background'
import { createGroup, createLine, createPath, createRect, createText } from '../model/factories'
import {
  ARTBOARD_ATTR,
  type GroupNode,
  type Project,
  type SceneNode,
  type Stroke,
} from '../model/types'
import { artboardStems, partOf, stillAt } from './export-part'
import { importSvg } from './svg-import'
import { exportStaticSvg } from './svg-export'

const stroke = (width: number, more: Partial<Stroke> = {}): Stroke => ({
  paint: { kind: 'solid', color: '#000' },
  width,
  cap: 'butt',
  join: 'miter',
  dash: [],
  dashOffset: 0,
  ...more,
})
const drawing = (nodes: SceneNode[], rootIds?: string[]): Project => ({
  ...makeProject({ bones: [], nodes, ...(rootIds ? { rootIds } : {}) }),
  width: 800,
  height: 600,
  background: '#ffffff',
})
const box = (
  id: string,
  x: number,
  y: number,
  more: Partial<Parameters<typeof createRect>[0]> = {},
) => createRect({ id, name: id, width: 40, height: 20, transform: { x, y }, ...more })
const part = (project: Project, ...ids: string[]) => partOf(stillAt(project, 0), ids)!
const size = ({ width, height }: Project) => ({ width, height })
const svgOf = (project: Project) => exportStaticSvg(project, 0)

/** the part's layers and the shift of the group that crops them */
const shown = ({ nodes, rootIds }: Project) => {
  const crop = nodes[rootIds[0]!] as GroupNode
  return { children: crop.children, x: crop.transform.x, y: crop.transform.y }
}
const imported = (body: string) =>
  importSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200" width="300" height="200">${body}</svg>`,
  ).project

describe('export of the selection', () => {
  it('the picture is the drawn box of the chosen layers, and the rest stays out', () => {
    const out = part(drawing([box('a', 10, 10), box('b', 100, 100)]), 'b')
    expect(size(out)).toEqual({ width: 40, height: 20 })
    expect(out).toMatchObject({ name: 'b', background: NO_BACKGROUND })
    expect(shown(out)).toEqual({ children: ['b'], x: -100, y: -100 })
    expect(out.nodes.a).toBeUndefined()
  })

  it('a stroke counts by half its width, its miters by their tips and its caps by their kind', () => {
    expect(size(part(drawing([box('a', 50, 50, { stroke: stroke(10) })]), 'a'))).toEqual({
      width: 50,
      height: 30,
    })
    const spike = (join: Stroke['join']) =>
      part(
        drawing([
          createPath({ id: 'p', d: 'M100 100 L120 60 L140 100', stroke: stroke(10, { join }) }),
        ]),
        'p',
      )
    // the tip: 5 / sin(26.565°) = 11.18 above the point; a round join ends 5 above it
    expect(spike('miter').height).toBe(55)
    expect(spike('round').height).toBe(48)
    const line = (cap: Stroke['cap']) =>
      size(
        part(
          drawing([
            createLine({
              id: 'l',
              transform: { x: 50, y: 50 },
              x2: 100,
              y2: 0,
              stroke: stroke(10, { cap }),
            }),
          ]),
          'l',
        ),
      )
    expect(line('butt')).toEqual({ width: 100, height: 10 })
    expect(line('square')).toEqual({ width: 110, height: 10 })
    expect(line('round')).toEqual({ width: 110, height: 10 })
  })

  it('a turned curve is boxed by its extremes', () => {
    const circle = 'M50 0 A50 50 0 1 1 -50 0 A50 50 0 1 1 50 0 Z'
    const out = part(
      drawing([
        createPath({
          id: 'p',
          d: circle,
          transform: { x: 200, y: 200, rotation: 30 },
          stroke: stroke(4),
        }),
      ]),
      'p',
    )
    expect(out.width).toBeGreaterThanOrEqual(104)
    expect(out.width).toBeLessThanOrEqual(106)
  })

  it('blur and shadow count, a hidden layer does not', () => {
    const project = drawing([
      { ...box('a', 100, 100), blur: 2 },
      { ...box('b', 100, 100), shadow: { x: 10, y: 5, blur: 1, color: '#000', opacity: 1 } },
      box('c', 700, 500, { visible: false }),
    ])
    expect(size(part(project, 'a', 'c'))).toEqual({ width: 52, height: 32 })
    expect(size(part(project, 'b'))).toEqual({ width: 53, height: 28 })
    expect(partOf(stillAt(project, 0), ['c'])).toBeNull()
  })

  it('a layer in a group keeps the group and what clips it, which cuts the picture', () => {
    const project = drawing(
      [
        {
          ...createGroup({ id: 'g', children: ['a', 'b', 'k'], transform: { x: 100, y: 0 } }),
          clip: true,
        },
        box('a', 0, 0),
        box('b', 10, 0),
        box('k', 20, 0, { width: 10 }),
      ],
      ['g'],
    )
    const out = part(project, 'a')
    expect(out.nodes.g).toMatchObject({ clip: true, children: ['a', 'k'] })
    expect(size(out)).toEqual({ width: 10, height: 20 })
    // the clipping shape draws nothing alone: all it cuts comes
    expect(part(project, 'k').nodes.g).toMatchObject({ children: ['a', 'b', 'k'] })
  })

  it('a clone brings the layer it shows, not shown itself', () => {
    const { project } = importSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
      <rect id="one" x="10" y="10" width="20" height="20"/>
      <g id="copy"><use href="#one" x="50"/></g></svg>`,
      { measureBBox: () => ({ x: 60, y: 10, width: 20, height: 20 }) },
    )
    const clone = Object.values(project.nodes).find(({ type }) => type === 'foreign')!
    const out = part(project, clone.id)
    expect(out).toMatchObject({ width: 20, height: 20 })
    expect(exportStaticSvg(out, 0)).toMatch(
      /<g[^>]*(display="none"|display:none)[^>]*>\s*<rect[^>]*id="one"/,
    )
  })

  it('what the layers refer to goes with them, and other definitions stay out', () => {
    const { project } =
      importSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
      <title>All</title>
      <defs>
        <pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="url(#ink)"/></pattern>
        <linearGradient id="ink"><stop offset="0" stop-color="red"/></linearGradient>
        <pattern id="other" width="4" height="4"><rect width="2" height="2"/></pattern>
      </defs>
      <rect id="one" x="10" y="10" width="20" height="20" fill="url(#dots)"/>
      <rect id="two" x="60" y="10" width="20" height="20" fill="url(#other)"/>
    </svg>`)
    const one = Object.values(project.nodes).find(
      (node) => node.name === 'one' || node.id === 'one',
    )!
    const svg = svgOf(part(project, one.id))
    expect(svg).toContain('id="dots"')
    expect(svg).toContain('id="ink"')
    expect(svg).not.toContain('id="other"')
    expect(svg).toMatch(/viewBox="0 0 20 20"/)
    expect(svg).not.toContain('>All<')
  })

  it('a hidden mask still hides what it masks', () => {
    const project = drawing(
      [
        { ...createGroup({ id: 'g', children: ['a', 'm'] }), mask: 'alpha' as const },
        box('a', 0, 0),
        box('m', 0, 0, { visible: false }),
      ],
      ['g'],
    )
    expect(partOf(stillAt(project, 0), ['a'])).toBeNull()
  })

  it('a clone keeps its distance from the layer it shows', () => {
    const project = imported(
      '<rect id="a" x="30" y="10" width="20" height="20"/><use id="b" href="#a" x="80"/>',
    )
    const ids = [...project.rootIds]
    const out = part(project, ...ids)
    expect(shown(out).children).toEqual(ids)
    expect(svgOf(out)).toMatch(/<use[^>]*x="80"/)
    // the clone's own layer is not shifted: only the group round both is
    expect(out.nodes[ids[1]!]!.transform).toEqual(project.nodes[ids[1]!]!.transform)
  })

  it('kept markup nobody measured is never left out', () => {
    const project = imported('<rect id="a" width="20" height="20"/><use id="b" href="#a" x="80"/>')
    expect(size(part(project, project.rootIds[1]!))).toEqual({ width: 300, height: 200 })
  })

  it("a kept filter's region turns with its layer, and the file's own markers count", () => {
    const turned = imported(`<defs><filter id="f" width="200%"><feOffset dx="30"/></filter></defs>
      <rect id="a" x="100" y="100" width="30" height="10" transform="rotate(90 100 100)" filter="url(#f)"/>`)
    const { width, height } = part(turned, turned.rootIds[0]!)
    expect(height).toBeGreaterThanOrEqual(60)
    expect(width).toBeLessThanOrEqual(14)
    const arrow =
      imported(`<defs><marker id="m" markerWidth="10" markerHeight="10" refX="0" refY="5" orient="auto"><path d="M0 0L10 5L0 10Z"/></marker></defs>
      <path id="p" d="M50 50H140" stroke="#000" stroke-width="2" marker-end="url(#m)"/>`)
    const line = part(arrow, arrow.rootIds[0]!)
    expect(line.height).toBeGreaterThanOrEqual(20)
    expect(line.width).toBeGreaterThanOrEqual(110)
  })

  it('an animated drawing gives the still picture of the moment', () => {
    const project = drawing([box('a', 0, 0)])
    project.duration = 1000
    project.tracks = [
      {
        id: 't',
        nodeId: 'a',
        property: 'scaleX',
        keyframes: [
          { id: '0', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: '1', time: 1000, value: 3, easing: { kind: 'linear' } },
        ],
      },
    ]
    const out = partOf(stillAt(project, 500), ['a'])!
    expect(out.tracks).toEqual([])
    expect(out.width).toBe(80)
  })

  it('a text is boxed by its outline, else by an estimate no letter leaves', () => {
    const project = drawing([
      createText({ id: 't', text: 'Hi', fontSize: 20, transform: { x: 100, y: 100 } }),
    ])
    const outlined = partOf(stillAt(project, 0), ['t'], new Map([['t', 'M1 0 L15 0 L15 -14 Z']]))!
    expect(size(outlined)).toEqual({ width: 14, height: 14 })
    expect(part(project, 't').width).toBeGreaterThanOrEqual(30)
  })
})

describe('artboards', () => {
  const board = (id: string, name: string, x: number, y: number) =>
    createRect({
      id,
      name,
      width: 48,
      height: 48,
      transform: { x, y },
      fill: { kind: 'none' },
      attrs: { [ARTBOARD_ATTR]: '' },
    })

  it('an artboard exports its rectangle with what lies in it and the background', () => {
    const project = drawing([
      box('a', 104, 114),
      box('b', 300, 300),
      board('one', 'Home', 100, 100),
      board('two', 'Bell', 290, 290),
    ])
    const out = part(project, 'one')
    expect(out).toMatchObject({ name: 'Home', width: 48, height: 48, background: '#ffffff' })
    expect(shown(out)).toEqual({ children: ['a'], x: -100, y: -100 })
  })

  it('a clip over two icons does not bring the other icon into an artboard', () => {
    const project = drawing(
      [
        { ...createGroup({ id: 'g', children: ['a', 'b', 'k'] }), clip: true as const },
        box('a', 5, 5),
        box('b', 200, 5),
        box('k', 0, 0, { width: 250, height: 50 }),
        board('one', 'Home', 0, 0),
      ],
      ['g', 'one'],
    )
    const out = part(project, 'one')
    expect(out.nodes.g).toMatchObject({ children: ['a', 'k'] })
    expect(out.nodes.b).toBeUndefined()
  })

  it('the artboards are listed with their names, a hidden one left out', () => {
    const project = drawing([
      board('one', 'Home', 0, 0),
      { ...board('two', 'Bell', 60, 0), visible: false },
      box('a', 0, 0),
    ])
    expect(artboardsOf(project)).toEqual([
      { id: 'one', name: 'Home', x: 0, y: 0, width: 48, height: 48 },
    ])
  })

  it('each file has its own name', () => {
    const stems = artboardStems(['Home', 'home', 'a/b', '..', ''].map((name) => ({ name })))
    expect(new Set(stems.map((stem) => stem.toLowerCase())).size).toBe(5)
    expect(stems.slice(0, 2)).toEqual(['Home', 'home-2'])
    for (const stem of stems) expect(stem).not.toMatch(/[\\/]|^\.|\.$|^$/)
  })

  it('an artboard comes back from the saved file, and the file draws nothing for it', () => {
    const svg = svgOf(drawing([board('one', 'Home', 10, 20)]))
    expect(svg).toMatch(/<rect[^>]*data-gladoffice-artboard=""[^>]*/)
    expect(svg).toMatch(/<rect[^>]*fill="none"/)
    expect(artboardsOf(importSvg(svg).project)).toMatchObject([{ name: 'Home', x: 10, y: 20 }])
  })
})
