// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { displayProjectAt } from '../engine/apply'
import { applyMatrix, getNodeWorldBBox, getNodeWorldMatrix } from '../model/geometry'
import type { GroupNode, Project, SceneNode } from '../model/types'
import { importLottie } from './lottie-import'

type Json = Record<string, unknown>

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const SQUARE = {
  v: [
    [0, 0],
    [10, 0],
    [10, 10],
  ],
  i: [
    [0, 0],
    [0, 0],
    [0, 0],
  ],
  o: [
    [0, 0],
    [0, 0],
    [0, 0],
  ],
  c: true,
}
const still = (k: unknown) => ({ a: 0, k })
const keys = (...entries: Array<[number, number[] | number]>) => ({
  a: 1,
  k: entries.map(([t, s]) => ({ t, s: Array.isArray(s) ? s : [s] })),
})
const transform = (extra: Json = {}): Json => ({
  a: still([0, 0, 0]),
  p: still([0, 0, 0]),
  s: still([100, 100, 100]),
  r: still(0),
  o: still(100),
  ...extra,
})
const rectangle = (x: number, y: number, w: number, h: number): Json => ({
  ty: 'rc',
  p: still([x + w / 2, y + h / 2]),
  s: still([w, h]),
  r: still(0),
})
const fill = { ty: 'fl', c: still([0, 0, 1, 1]), o: still(100) }
const shapeLayer = (name: string, shapes: Json[], extra: Json = {}): Json => ({
  ty: 4,
  nm: name,
  ip: 0,
  op: 60,
  st: 0,
  ks: transform(),
  shapes: [...shapes, fill],
  ...extra,
})
const doc = (layers: Json[], extra: Json = {}): Json => ({
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 200,
  h: 200,
  layers,
  ...extra,
})

function root(project: Project): SceneNode {
  return project.nodes[project.rootIds[0]]
}

function trackTimes(project: Project, nodeId: string, property: string): number[] {
  const track = project.tracks.find(
    (entry) => entry.nodeId === nodeId && entry.property === property,
  )
  return (track?.keyframes ?? []).map((keyframe) => Math.round(keyframe.time * 100) / 100)
}

describe('Lottie import: layers', () => {
  it("a layer's keys follow its start time and it shows only between its in and out points", () => {
    const moving = shapeLayer('Moving', [rectangle(0, 0, 10, 10)], {
      st: 10,
      ip: 10,
      op: 40,
      ks: transform({ p: keys([0, [0, 0, 0]], [10, [100, 0, 0]]) }),
    })
    const gone = shapeLayer('Gone', [rectangle(0, 0, 10, 10)], { ip: 70, op: 90 })
    const { project } = importLottie(doc([moving, gone]))
    expect(project.rootIds).toHaveLength(1)
    const node = root(project)
    expect(trackTimes(project, node.id, 'x')).toEqual([333.33, 666.67])
    const opacityAt = (ms: number) => displayProjectAt(project, ms).nodes[node.id].opacity
    expect(opacityAt(200)).toBe(0)
    expect(opacityAt(400)).toBe(1)
    expect(opacityAt(1400)).toBe(0)
  })

  it('a solid layer imports as a filled rectangle', () => {
    const { project, warnings } = importLottie(
      doc([
        {
          ty: 1,
          nm: 'Solid',
          ip: 0,
          op: 60,
          sw: 50,
          sh: 20,
          sc: '#ff0000',
          ks: transform({ p: still([10, 10, 0]) }),
        },
      ]),
    )
    expect(warnings).toEqual([])
    const node = root(project)
    expect(node).toMatchObject({ type: 'rect', width: 50, height: 20 })
    expect(node.fill).toEqual({ kind: 'solid', color: '#ff0000' })
    expect(getNodeWorldBBox(project, node.id)).toMatchObject({ x: 10, y: 10, width: 50 })
  })

  it('an image layer imports its embedded picture and leaves out a linked one', () => {
    const { project, warnings } = importLottie(
      doc(
        [
          { ty: 2, nm: 'Embedded', refId: 'inside', ip: 0, op: 60, ks: transform() },
          { ty: 2, nm: 'Linked', refId: 'outside', ip: 0, op: 60, ks: transform() },
        ],
        {
          assets: [
            { id: 'inside', w: 4, h: 2, u: '', p: PNG, e: 1 },
            { id: 'outside', w: 4, h: 2, u: 'https://example.com/', p: 'photo.png' },
          ],
        },
      ),
    )
    expect(project.rootIds).toHaveLength(1)
    expect(root(project)).toMatchObject({ type: 'image', href: PNG, width: 4, height: 2 })
    expect(warnings).toEqual([
      'Image “outside” of layer “Linked” is not inside the file and was left out.',
    ])
  })

  it('a precomposition imports as a group of its layers in its own time', () => {
    const inner = shapeLayer('Inner', [rectangle(0, 0, 10, 10)], {
      ks: transform({ p: keys([0, [0, 0, 0]], [10, [100, 0, 0]]) }),
    })
    const { project, warnings } = importLottie(
      doc(
        [
          {
            ty: 0,
            nm: 'Comp',
            refId: 'comp',
            ip: 0,
            op: 60,
            st: 5,
            sr: 2,
            w: 200,
            h: 200,
            ks: transform({ p: still([50, 0, 0]) }),
          },
        ],
        { assets: [{ id: 'comp', layers: [inner] }] },
      ),
    )
    expect(warnings).toEqual([])
    const group = root(project) as GroupNode
    expect(group).toMatchObject({ type: 'group', name: 'Comp' })
    expect(group.transform.x).toBe(50)
    const child = project.nodes[group.children[0]]
    // inner frame 10 is frame 5 + 2 · 10 = 25 of the document
    expect(trackTimes(project, child.id, 'x')).toEqual([166.67, 833.33])
  })

  it('a text layer imports as text in its font, size and colour', () => {
    const { project } = importLottie(
      doc(
        [
          {
            ty: 5,
            nm: 'Title',
            ip: 0,
            op: 60,
            ks: transform({ p: still([100, 50, 0]) }),
            t: {
              d: {
                k: [
                  {
                    t: 0,
                    s: { s: 24, f: 'Inter-Bold', t: 'Hi\rThere', j: 2, fc: [1, 0, 0], lh: 30 },
                  },
                ],
              },
              a: [],
            },
          },
        ],
        { fonts: { list: [{ fName: 'Inter-Bold', fFamily: 'Inter', fStyle: 'Bold' }] } },
      ),
    )
    const group = root(project) as GroupNode
    expect(group.transform).toMatchObject({ x: 100, y: 50 })
    const lines = group.children.map((id) => project.nodes[id])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      type: 'text',
      text: 'Hi',
      fontFamily: 'Inter',
      fontSize: 24,
      fontWeight: 700,
      textAnchor: 'middle',
      fill: { kind: 'solid', color: '#ff0000' },
    })
    expect(lines[1]).toMatchObject({ text: 'There', transform: { y: 30 } })
  })

  it('an animated anchor is baked into the position', () => {
    const { project, warnings } = importLottie(
      doc([
        shapeLayer('Spin', [{ ty: 'sh', ks: still(SQUARE) }], {
          ks: transform({
            a: keys([0, [0, 0, 0]], [10, [10, 0, 0]]),
            p: still([50, 50, 0]),
            r: still(90),
          }),
        }),
      ]),
    )
    expect(warnings).toEqual([])
    const id = root(project).id
    for (const frame of [0, 3, 5, 10]) {
      const shown = displayProjectAt(project, (frame * 1000) / 30)
      // players draw the anchor a(t) at the position at every frame
      const world = applyMatrix(getNodeWorldMatrix(shown, id), { x: frame, y: 0 })
      expect(world.x).toBeCloseTo(50, 6)
      expect(world.y).toBeCloseTo(50, 6)
    }
  })

  it('add masks clip the layer and other mask modes warn', () => {
    const square = (size: number) => ({
      v: [
        [0, 0],
        [size, 0],
        [size, size],
        [0, size],
      ],
      i: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      o: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
      c: true,
    })
    const { project, warnings } = importLottie(
      doc([
        shapeLayer('Masked', [rectangle(0, 0, 100, 100)], {
          ks: transform({ p: still([20, 0, 0]) }),
          hasMask: true,
          masksProperties: [
            {
              mode: 'a',
              pt: {
                a: 1,
                k: [
                  { t: 0, s: [square(50)] },
                  { t: 10, s: [square(80)] },
                ],
              },
            },
            { mode: 's', pt: still(square(10)) },
          ],
        }),
      ]),
    )
    const group = root(project) as GroupNode
    expect(group.clip).toBe(true)
    const clip = project.nodes[group.children[1]]
    expect(clip).toMatchObject({ type: 'path', d: 'M0 0 L50 0 L50 50 L0 50 Z' })
    expect(clip.transform.x).toBe(20)
    expect(trackTimes(project, clip.id, 'pathD')).toEqual([0, 333.33])
    expect(warnings).toEqual([
      'Masks on layer “Masked” other than add masks are unsupported and were left out.',
    ])
  })

  it("an alpha matte clips the next layer with the matte layer's shape", () => {
    const ellipse = { ty: 'el', p: still([50, 50]), s: still([40, 40]) }
    const { project, warnings } = importLottie(
      doc([
        shapeLayer('Matte', [ellipse], { td: 1 }),
        shapeLayer('Content', [rectangle(0, 0, 100, 100)], { tt: 1 }),
        shapeLayer('Luma matte', [{ ty: 'gr', it: [ellipse, rectangle(0, 0, 5, 5)] }], { td: 1 }),
        shapeLayer('Luma content', [rectangle(0, 0, 100, 100)], { tt: 3 }),
      ]),
    )
    expect(project.rootIds).toHaveLength(2)
    const [luma, alpha] = project.rootIds.map((id) => project.nodes[id] as GroupNode)
    expect(alpha.clip).toBe(true)
    expect(project.nodes[alpha.children[1]]).toMatchObject({ type: 'ellipse', rx: 20 })
    expect(luma.clip).toBe(true)
    expect(project.nodes[luma.children[1]].type).toBe('path')
    expect(warnings).toEqual([
      'The luma matte on layer “Luma content” was approximated as an alpha matte.',
    ])
  })
})
