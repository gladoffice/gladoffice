// SPDX-License-Identifier: Apache-2.0
/**
 * Source coordinates (docs/spec/svg-editor.md): paints and kept references measured in user
 * space, compared by pixels before import, on the canvas and after save, then after edits.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { render } from '@testing-library/svelte'
import { beforeAll, describe, expect, it } from 'vitest'
import CanvasNode from '../components/CanvasStage/CanvasNode.svelte'
import SceneDefs from '../components/CanvasStage/SceneDefs.svelte'
import { isConvertibleToPath } from '../engine/to-path'
import type { AnimTrack, PathNode, Project, SceneNode } from '../model/types'
import { byNode, SetNodePropsCommand } from '../store/commands'
import { ConvertToPathCommand } from '../store/path-commands'
import { exportAnimatedSvg } from './animated-svg-export'
import { deserializeProject, serializeProject } from './project-file'
import { exportStaticSvg } from './svg-export'
import { importSvg } from './svg-import'

const SIZE = 100
const ROOT =
  'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" width="100" height="100"'
const svg = (body: string) => `<svg ${ROOT}>${body}</svg>`

beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')
  await initWasm(readFileSync(wasm))
})

/** The pixels of `text`; a text, which needs a font file here, is drawn as a box at its x and y. */
function pixels(text: string): Uint8Array {
  const boxed = text.replace(
    /<text\b([^>]*)>[^<]*<\/text>/g,
    '<rect$1 width="60" height="20"></rect>',
  )
  return new Resvg(boxed).render().pixels
}

/** How many pixels of two drawings differ clearly (an edge may round differently). */
function difference(a: string, b: string): number {
  const [p, q] = [pixels(a), pixels(b)]
  expect(p.length).toBe(SIZE * SIZE * 4)
  let count = 0
  for (let at = 0; at < p.length; at += 4)
    if ([0, 1, 2, 3].some((channel) => Math.abs(p[at + channel]! - q[at + channel]!) > 40)) count++
  return count
}

/** The drawing as the canvas shows it. */
function canvas(project: Project): string {
  const target = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  document.body.appendChild(target)
  const mounted = [
    render(SceneDefs, { target, props: { project } }),
    ...project.rootIds.map((id) =>
      render(CanvasNode, { target, props: { nodes: project.nodes, id } }),
    ),
  ]
  const body = Array.from(target.children)
    .map((child) => new XMLSerializer().serializeToString(child))
    .join('')
  for (const { unmount } of mounted) unmount()
  target.remove()
  return svg(body)
}

function edited<T extends SceneNode>(project: Project, change: (node: T) => T): Project {
  const id = project.rootIds[0]!
  return { ...project, nodes: { ...project.nodes, [id]: change(project.nodes[id] as T) } }
}

const STOPS = '<stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/>'
const HALF = '<rect x="20" y="20" width="30" height="60" fill="#fff"/>'
/** name: the definition, and the shape's own attributes */
const REFERENCES: Record<string, [definition: string, attributes: string]> = {
  linear: [
    `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="20" y1="20" x2="80" y2="20">${STOPS}</linearGradient>`,
    'fill="url(#g)"',
  ],
  radial: [
    `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="45" cy="50" r="30" fx="40" fy="45">${STOPS}</radialGradient>`,
    'fill="url(#g)"',
  ],
  percent: [
    `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="20%" y1="0%" x2="80%" y2="0%">${STOPS}</linearGradient>`,
    'fill="none" stroke-width="8" stroke="url(#g)"',
  ],
  gradientTransform: [
    `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="30" y2="20" gradientTransform="translate(20) scale(2)">${STOPS}</linearGradient>`,
    'fill="url(#g)"',
  ],
  'clip and gradient': [
    `<clipPath id="c">${HALF}</clipPath><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="20" y1="20" x2="80" y2="80">${STOPS}</linearGradient>`,
    'fill="url(#g)" clip-path="url(#c)"',
  ],
  clip: [`<clipPath id="c">${HALF}</clipPath>`, 'fill="green" clip-path="url(#c)"'],
  'clip with use': [
    '<circle id="k" cx="40" cy="50" r="30"/><clipPath id="c"><use xlink:href="#k"/></clipPath>',
    'fill="green" style="clip-path:url(#c)"',
  ],
  mask: [
    `<mask id="c" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">${HALF}</mask>`,
    'fill="green" mask="url(#c)"',
  ],
  pattern: [
    '<pattern id="g" patternUnits="userSpaceOnUse" x="3" width="17" height="13"><rect width="10" height="8" fill="red"/></pattern>',
    'fill="url(#g)"',
  ],
  'filter region': [
    '<filter id="c" filterUnits="userSpaceOnUse" x="20" y="20" width="40" height="60"><feOffset dx="5"/></filter>',
    'fill="green" filter="url(#c)"',
  ],
  'blur and clip': [
    `<clipPath id="c">${HALF}</clipPath><filter id="b"><feGaussianBlur stdDeviation="1"/></filter>`,
    'fill="green" filter="url(#b)" clip-path="url(#c)"',
  ],
}
const SHAPES: Record<string, string> = {
  rect: '<rect x="20" y="20" width="60" height="55" %/>',
  circle: '<circle cx="50" cy="50" r="30" %/>',
  ellipse: '<ellipse cx="50" cy="50" rx="30" ry="20" %/>',
  line: '<line x1="20" y1="30" x2="80" y2="70" stroke="#080" stroke-width="12" %/>',
  text: '<text x="22" y="30" %>Hello</text>',
  path: '<path d="M20 20H80V75H20Z" %/>',
}
const TRANSFORMS = ['', 'rotate(10 50 50)', 'translate(4 -3) scale(.8)']

const CASES = Object.entries(SHAPES).flatMap(([shape, markup]) =>
  Object.entries(REFERENCES).flatMap(([reference, [definition, attributes]]) =>
    TRANSFORMS.map((transform) => {
      // the line's own stroke gives way to a stroke of the reference
      const own = attributes.includes('stroke=')
        ? markup.replace(' stroke="#080" stroke-width="12"', '')
        : markup
      const element = own.replace(
        '%',
        `${attributes}${transform ? ` transform="${transform}"` : ''}`,
      )
      return {
        name: `${shape}, ${reference}${transform ? `, ${transform}` : ''}`,
        source: (around = '', inner = element) =>
          svg(
            `<defs>${definition}</defs>${around ? `<g transform="${around}">${inner}</g>` : inner}`,
          ),
        element,
      }
    }),
  ),
)

describe('source coordinates', () => {
  it.each(CASES)('$name: the canvas and the saved file draw it as the source does', (example) => {
    const source = example.source()
    const { project } = importSvg(source)
    expect(difference(source, canvas(project)), 'canvas').toBeLessThan(5)
    const saved = exportStaticSvg(project)
    expect(difference(source, saved), 'saved').toBeLessThan(5)
    const reopened = importSvg(saved).project
    expect(difference(source, canvas(reopened)), 'reopened').toBeLessThan(5)
    expect(difference(source, exportStaticSvg(reopened)), 'saved again').toBeLessThan(5)
    const read = deserializeProject(serializeProject(project)).project
    expect(exportStaticSvg(read)).toBe(saved)
  })

  it.each(CASES)(
    '$name: moved, turned and scaled, its paint and references go along',
    (example) => {
      const { project } = importSvg(example.source())
      const { x, y } = Object.values(project.nodes)[0]!.transform
      const edits: Array<[string, (node: SceneNode) => SceneNode]> = [
        [
          'translate(9 -6)',
          (node) => ({ ...node, transform: { ...node.transform, x: x + 9, y: y - 6 } }),
        ],
        [
          `rotate(30 ${x} ${y})`,
          (node) => ({
            ...node,
            transform: { ...node.transform, rotation: node.transform.rotation + 30 },
          }),
        ],
        [
          'scale(1.2)',
          (node) => {
            const t = node.transform
            const scale = { scaleX: t.scaleX * 1.2, scaleY: t.scaleY * 1.2 }
            return { ...node, transform: { ...t, ...scale, x: x * 1.2, y: y * 1.2 } }
          },
        ],
      ]
      // resvg draws a filter's region in whole pixels: turning a source by 0.0001° moves up to
      // 230 of them, while a reference left behind moves more than 600
      const most = /filter|blur/.test(example.name) ? 250 : 5
      for (const [around, change] of edits) {
        const next = edited(project, change)
        const wanted = example.source(around)
        expect(difference(wanted, canvas(next)), `canvas, ${around}`).toBeLessThan(most)
        expect(difference(wanted, exportStaticSvg(next)), `saved, ${around}`).toBeLessThan(most)
      }
    },
  )

  it.each(CASES.filter(({ name }) => /^(rect|circle|ellipse|line)/.test(name)))(
    '$name: a path made from it looks the same',
    ({ source }) => {
      const { project } = importSvg(source())
      const node = project.nodes[project.rootIds[0]!]!
      expect(isConvertibleToPath(node)).toBe(true)
      const converted = ConvertToPathCommand(project, [node.id])!.apply(project)
      expect(converted.nodes[node.id]!.type).toBe('path')
      expect(difference(source(), canvas(converted)), 'canvas').toBeLessThan(5)
      expect(difference(source(), exportStaticSvg(converted)), 'saved').toBeLessThan(5)
    },
  )

  it.each(CASES.filter(({ name }) => /^rect/.test(name)))(
    '$name: resized from its right and bottom sides, its paint and references stay',
    ({ source, element }) => {
      const { project } = importSvg(source())
      const next = edited(project, (node) => ({ ...node, width: 40, height: 70 }) as SceneNode)
      const wanted = source(
        '',
        element.replace('width="60"', 'width="40"').replace('height="55"', 'height="70"'),
      )
      expect(difference(wanted, canvas(next)), 'canvas').toBeLessThan(5)
      expect(difference(wanted, exportStaticSvg(next)), 'saved').toBeLessThan(5)
    },
  )

  const CLIPPED = svg(
    `<defs><clipPath id="c">${HALF}</clipPath></defs><rect x="20" y="20" width="60" height="55" clip-path="url(#c)"/>`,
  )

  it('an unedited shape with a kept reference is written with its own x and y', () => {
    const saved = exportStaticSvg(importSvg(CLIPPED).project)
    expect(saved).toMatch(/<rect(?=[^>]* x="20" y="20")(?=[^>]*clip-path="url\(#c\)")[^>]*>/)
    expect(saved).not.toContain('translate(')
  })

  it('a shape without a kept reference has no origin, and its move folds into x and y', () => {
    const { project } = importSvg(svg('<rect x="20" y="20" width="60" height="55"/>'))
    expect(Object.values(project.nodes)[0]).not.toHaveProperty('origin')
    expect(serializeProject(project)).not.toContain('"minor"')
    expect(exportStaticSvg(project)).toContain('x="20" y="20"')
  })

  it('a kept animateTransform turns a shape at x and y about the point it named', () => {
    const { project } = importSvg(
      svg(
        '<rect x="20" y="20" width="10" height="10"><animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="1s"/></rect>',
      ),
    )
    const saved = exportStaticSvg(project)
    expect(saved).toMatch(/<rect[^>]* x="20" y="20"/)
    expect(saved).not.toMatch(/<rect[^>]* transform=/)
  })

  it('a kept animateTransform that replaces the transform goes along with its layer', () => {
    const turning = (attributes = '') =>
      importSvg(
        svg(
          `<rect x="20" y="20" width="10" height="10"${attributes}><animateTransform attributeName="transform" type="rotate" from="0 25 25" to="360 25 25" dur="1s"/></rect>`,
        ),
      ).project
    const saved = exportStaticSvg(
      edited(turning(), (node) => ({ ...node, transform: { ...node.transform, x: 60 } })),
    )
    expect(saved).toMatch(/<rect[^>]* transform="translate\(40 0\)"/)
    expect(saved).toContain('additive="sum"')
    // it takes the place of a transform the source had
    expect(exportStaticSvg(turning(' transform="scale(2)"'))).not.toContain('additive')
  })

  it('an animateTransform that names its target, or shares it, stays as it was written', () => {
    const turn = (attributes = '') =>
      `<animateTransform attributeName="transform" type="rotate" from="0" to="90" dur="1s"${attributes}/>`
    const box = (attributes: string, inner = '') =>
      `<rect id="a" width="10" height="10"${attributes}>${inner}</rect>`
    for (const name of ['href', 'xlink:href']) {
      const named = turn(` ${name}="#a"`)
      for (const body of [
        `<g>${box(' transform="rotate(20)"')}${named}</g>`,
        `${box('', turn())}<g>${named}</g>`,
        box('', named),
      ])
        expect(exportStaticSvg(importSvg(svg(body)).project), body).not.toContain('additive')
    }
  })

  it.each([
    ['0', '0', '1', '1'],
    ['80%', '10%', '30%', '90%'],
  ])('a diagonal gradient of the box (%s %s to %s %s) keeps its angle', (x1, y1, x2, y2) => {
    for (const shape of [
      '<rect x="10" y="40" width="80" height="20"',
      '<ellipse cx="50" cy="50" rx="10" ry="40"',
    ]) {
      const source = svg(
        `<defs><linearGradient id="g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${STOPS}</linearGradient></defs>${shape} fill="url(#g)"/>`,
      )
      const { project } = importSvg(source)
      expect(difference(source, canvas(project)), 'canvas').toBeLessThan(5)
      expect(difference(source, exportStaticSvg(project)), 'saved').toBeLessThan(5)
    }
  })

  it('a clipped text written as outlines stays in place and in its clip', () => {
    const { project } = importSvg(
      svg(
        `<defs><clipPath id="c">${HALF}</clipPath></defs><text x="22" y="30" clip-path="url(#c)">Hi</text>`,
      ),
    )
    const outlines = new Map([[project.rootIds[0]!, 'M0 0H60V20H0Z']])
    const saved = exportStaticSvg(project, undefined, { text: { outlines } })
    const wanted = svg(
      `<defs><clipPath id="c">${HALF}</clipPath></defs><path d="M22 30H82V50H22Z" clip-path="url(#c)"/>`,
    )
    expect(difference(wanted, saved)).toBeLessThan(5)
  })

  it('an origin makes the model minor 2, so an older version does not write over it', () => {
    const { project } = importSvg(CLIPPED)
    const json = serializeProject(project)
    expect(json).toContain('"minor":2')
    const node = Object.values(deserializeProject(json).project.nodes)[0]
    expect(node?.origin).toEqual({ x: 20, y: 20 })
  })

  it('a keyed position follows a clipped shape turned into a path', () => {
    const { project } = importSvg(CLIPPED)
    const nodeId = project.rootIds[0]!
    const key = (time: number, value: number) => ({
      id: `k${time}`,
      time,
      value,
      easing: { kind: 'linear' as const },
    })
    const keyed: Project = {
      ...project,
      tracks: [
        { id: 't', nodeId, property: 'x', keyframes: [key(0, 20), key(project.duration, 50)] },
      ],
    }
    const converted = ConvertToPathCommand(keyed, [nodeId])!.apply(keyed)
    for (const at of [0, 1500, 3000])
      expect(difference(exportStaticSvg(keyed, at), exportStaticSvg(converted, at))).toBeLessThan(5)
    // the animated file: the moving group holds the shape written at its own x and y
    expect(exportAnimatedSvg(keyed, { loop: true })).toMatch(
      /<rect(?=[^>]* x="20" y="20")(?=[^>]* transform="translate\(-20 -20\)")[^>]*>/,
    )
    // and a path's keyed outline is written there too
    const outlined: Project = {
      ...converted,
      tracks: [
        {
          id: 'd',
          nodeId,
          property: 'pathD',
          keyframes: [
            { ...key(0, 0), value: 'M0 0L60 0L60 55Z' },
            { ...key(3000, 0), value: 'M0 0L40 0L60 55Z' },
          ],
        },
      ],
    }
    expect(exportAnimatedSvg(outlined, { loop: true })).toMatch(/values="M20 20 ?L80 20/)
  })

  it("a clipped path's keyed outlines keep their commands, so a circle morphs into a diamond", () => {
    const { project } = importSvg(
      svg(
        `<defs><clipPath id="c">${HALF}</clipPath></defs><circle cx="50" cy="50" r="30" clip-path="url(#c)"/>`,
      ),
    )
    const nodeId = project.rootIds[0]!
    const converted = ConvertToPathCommand(project, [nodeId])!.apply(project)
    const linear = { kind: 'linear' as const }
    // the same commands, every handle on its own point
    const diamond = 'M30 0 C30 0 0 30 0 30 C0 30 -30 0 -30 0 C-30 0 0 -30 0 -30 C0 -30 30 0 30 0 Z'
    const circle = (converted.nodes[nodeId] as PathNode).d
    expect(circle.replace(/[^A-Z]/g, '')).toBe(diamond.replace(/[^A-Z]/g, ''))
    const keyframes = [circle, diamond].map((value, index) => ({
      id: `k${index}`,
      time: index * 1000,
      value,
      easing: linear,
    }))
    const tracks: AnimTrack[] = [{ id: 'd', nodeId, property: 'pathD', keyframes }]
    const saved = exportAnimatedSvg({ ...converted, tracks }, { loop: true })
    expect(saved).not.toContain('incompatible')
    expect(saved).toContain('calcMode="spline"')
    expect(saved).toContain('M80 50 C80 50 50 80 50 80')
  })

  it('a clipped shape turned into a path keeps its x and y, so setting x places it as before', () => {
    const { project } = importSvg(CLIPPED)
    const id = project.rootIds[0]!
    const converted = ConvertToPathCommand(project, [id])!.apply(project)
    expect(converted.nodes[id]!.transform).toEqual(project.nodes[id]!.transform)
    const move = <T extends SceneNode>(node: T): T => ({
      ...node,
      transform: { ...node.transform, x: 30 },
    })
    const wanted = exportStaticSvg(edited(project, move))
    expect(difference(wanted, exportStaticSvg(edited(converted, move)))).toBeLessThan(5)
    expect(difference(wanted, canvas(edited(converted, move)))).toBeLessThan(5)
  })

  it('a solid fill in place of the only kept reference drops the origin', () => {
    const { project } = importSvg(
      svg(
        `<defs>${REFERENCES.pattern![0]}</defs><rect x="20" y="20" width="60" height="55" fill="url(#g)"/>`,
      ),
    )
    const id = project.rootIds[0]!
    const fill = { kind: 'solid' as const, color: '#00ff00' }
    const next = SetNodePropsCommand([id], byNode({ [id]: { fill } })).apply(project)
    expect(next.nodes[id]!.origin).toBeUndefined()
    expect(serializeProject(next)).not.toContain('"minor"')
  })

  it('a moved shape whose kept animation starts at 0 plays it at its new place', () => {
    const { project } = importSvg(
      svg(
        '<rect width="10" height="10"><animate attributeName="x" values="0;60" dur="1s"/></rect>',
      ),
    )
    expect(exportStaticSvg(project)).not.toContain('translate(')
    const moved = edited(project, (node) => ({
      ...node,
      transform: { ...node.transform, x: 25 },
    }))
    expect(exportStaticSvg(moved)).toMatch(/<rect(?![^>]* x=)[^>]* transform="translate\(25 0\)"/)
  })

  it('a kept gradient keeps the mapped gradient its href takes the stops from', () => {
    const source = svg(
      `<defs><linearGradient id="a" gradientUnits="userSpaceOnUse" x1="10" x2="90">${STOPS}</linearGradient><linearGradient id="b" xlink:href="#a" gradientUnits="userSpaceOnUse" x1="50" x2="60"/></defs><path d="M10 10H90V40H10Z" fill="url(#a)"/><path d="M10 50H90V80H10Z" fill="url(#b)"/>`,
    )
    expect(difference(source, exportStaticSvg(importSvg(source).project))).toBeLessThan(5)
  })
})

describe('box gradients on paths', () => {
  const boxed = (d: string, gradient = '') =>
    svg(
      `<defs><linearGradient id="g"${gradient}>${STOPS}</linearGradient></defs><path d="${d}" fill="url(#g)"/>`,
    )
  it.each([
    ['relative lines', 'm60 20h30v60h-30z'],
    ['H and V', 'M60 20H90V80H60Z'],
    ['arcs', 'M30 50A25 25 0 0 1 80 50A25 25 0 0 1 30 50Z'],
    ['arc flags without spaces', 'M30 50a25 25 0 0150 0 25 25 0 01-50 0z'],
  ])('%s: the gradient spans the path itself', (_name, d) => {
    for (const gradient of ['', ' x1="0" y1="0" x2="0" y2="1"']) {
      const source = boxed(d, gradient)
      const { project } = importSvg(source)
      expect(difference(source, canvas(project)), 'canvas').toBeLessThan(5)
      expect(difference(source, exportStaticSvg(project)), 'saved').toBeLessThan(5)
    }
  })

  // SVG 2 and the browsers measure the curve itself; resvg would measure its handles
  it.each([
    ['cubic curves', 'M20 50C20-40 80-40 80 50Z', { x: 20, y: -17.5, width: 60, height: 67.5 }],
    [
      'smooth and quadratic curves',
      'M20 50q15-60 30 0t30 0s-10 60-60 0z',
      { x: 20, y: 20, width: 60, height: 60 },
    ],
  ])('%s: the box is the curve, not its handles', (_name, d, box) => {
    const { project } = importSvg(boxed(d, ' x1="0" y1="0" x2="1" y2="1"'))
    const { fill } = project.nodes[project.rootIds[0]!]!
    if (fill.kind !== 'linear-gradient') throw new Error('Expected a linear gradient')
    const { from, to } = fill
    expect(from).toEqual({ x: box.x, y: box.y })
    // where a corner of the box lies between the two ends
    const offset = (x: number, y: number) =>
      (x * (to.x - from.x) + y * (to.y - from.y)) / ((to.x - from.x) ** 2 + (to.y - from.y) ** 2)
    expect(offset(box.width, box.height)).toBeCloseTo(1)
    expect(offset(box.width, 0)).toBeCloseTo(0.5)
    expect(offset(0, box.height)).toBeCloseTo(0.5)
  })
})
