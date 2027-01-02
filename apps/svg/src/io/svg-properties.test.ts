// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { fc } from '../../../../tools/testing/properties'
import { createRect, createEllipse, createGroup, createBlankProject } from '../model/factories'
import { getNodeWorldMatrix, paintOrder } from '../model/geometry'
import type { Project } from '../model/types'
import { importSvg } from './svg-import'
import { exportStaticSvg } from './svg-export'

// SVG lengths and transform angles are written to six decimal places.
function near(value: unknown): unknown {
  if (typeof value === 'number') return expect.closeTo(value, 5)
  if (Array.isArray(value)) return value.map(near)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, near(v)]))
  return value
}
function drawing(p: Project) {
  return paintOrder(p).map((id) => {
    const n = p.nodes[id]!
    const geometry =
      n.type === 'rect'
        ? [n.width, n.height, n.rx, n.ry ?? n.rx]
        : n.type === 'ellipse'
          ? [n.rx, n.ry]
          : []
    return {
      type: n.type,
      geometry,
      transform: getNodeWorldMatrix(p, id),
      opacity: n.opacity,
      fill: n.fill,
      stroke: n.stroke,
    }
  })
}
function reopen(p: Project) {
  const svg = exportStaticSvg(p, undefined, { background: false })
  const back = importSvg(svg).project
  expect(drawing(back), svg).toEqual(near(drawing(p)))
}

const coord = fc.integer({ min: -500, max: 500 })
const size = fc.integer({ min: 1, max: 120 })
const shape = fc.record({
  x: coord,
  y: coord,
  rotation: fc.integer({ min: -180, max: 180 }),
  width: size,
  height: size,
  oval: fc.boolean(),
  color: fc.constantFrom('#00aa88', '#ff7788', '#000000'),
  opacity: fc.nat(10),
})
it('static SVG preserves the painted model in world coordinates', async () => {
  await fc.assert(
    fc.property(fc.array(shape, { minLength: 1, maxLength: 4 }), coord, (items, x) => {
      const p = createBlankProject()
      const children = items.map(({ x, y, rotation, width, height, oval, color, opacity }, i) => {
        const id = 's' + i
        const props = {
          id,
          transform: { x, y, rotation },
          opacity: opacity / 10,
          fill: { kind: 'solid' as const, color },
        }
        p.nodes[id] = oval
          ? createEllipse({ ...props, rx: width, ry: height })
          : createRect({ ...props, width, height })
        return id
      })
      p.nodes.g = createGroup({ id: 'g', children, transform: { x } })
      p.rootIds = ['g']
      reopen(p)
    }),
  )
})

it('imported styles, gradients and transformed instances keep their geometry and paint', async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom('10px', '1cm', '25%', '12pt', '0.001'),
      fc.constantFrom('fill="url(#ink)"', 'style="fill:url(#ink)"', 'class="ink"'),
      coord,
      fc.constantFrom('rotate(30)', 'scale(2 1)', 'matrix(1 0 0.1 1 4 5)'),
      fc.boolean(),
      (unit, style, x, transform, oval) => {
        const shape = oval
          ? '<ellipse rx="12" ry="7" cx="4"/>'
          : '<rect width="' + unit + '" height="10" x="2"/>'
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 120 90"><style>.ink{fill:url(#ink)}</style><defs><linearGradient id="ink" x2="75%"><stop stop-color="#f00"/><stop offset="100%" stop-color="#000"/></linearGradient><g id="a">' +
          shape +
          '</g></defs><g ' +
          style +
          ' transform="' +
          transform +
          '"><use href="#a" x="' +
          x +
          '"/>' +
          shape +
          '</g></svg>'
        reopen(importSvg(svg).project)
      },
    ),
  )
})
