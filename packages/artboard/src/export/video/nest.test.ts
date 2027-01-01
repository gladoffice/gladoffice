// SPDX-License-Identifier: Apache-2.0
// Groups drawn as one picture in the video export (docs/spec/editors/design-animation.md,
// Groups as one picture): what is put on an op, what on a group, and how draw.ts draws it.
// The pixels against the browser's: e2e/web/video-look.spec.ts.
import { describe, expect, it } from 'vitest'
import type { MotionFrame } from '../../animation/frame'
import type { ElementState } from '../../animation/sample'
import { drawFrame, type Ctx2D, type DrawnPage } from './draw'
import { blurScene } from './blur'
import {
  IDENTITY,
  pageOps,
  rotation,
  translate,
  type DrawOp,
  type PageMeta,
  type TargetGeom,
} from './scene'

const geom = (over: Partial<TargetGeom> = {}): TargetGeom => ({
  parent: IDENTITY,
  cx: 50,
  cy: 50,
  w: 100,
  h: 100,
  box: IDENTITY,
  ...over,
})
const rect = { x: 0, y: 0, w: 100, h: 100 }

function opsOf(
  chains: string[][],
  frames: Record<string, MotionFrame & Partial<ElementState>>,
  targets: Record<string, Partial<TargetGeom>> = {},
) {
  const keys = new Set(chains.flat())
  const meta: PageMeta = {
    width: 400,
    height: 200,
    targets: Object.fromEntries([...keys].map((k) => [k, geom(targets[k])])),
    layers: chains.map((chain) => ({ chain, rect })),
  }
  const states = new Map(
    Object.entries(frames).map(([k, f]) => [k, { visible: true, base: 1, ...f } as ElementState]),
  )
  return { meta, ops: pageOps(meta, states) }
}
const keys = (ops: DrawOp[]) => ops.map((o) => (o.groups ?? []).map((g) => g.key))

describe('groups as one picture', () => {
  it("a group's blur goes over the clip inside it", () => {
    const { ops } = opsOf([['g', 'a']], { g: { blur: 6 }, a: { inset: [10, 10, 10, 10] } })
    expect(ops[0]!.filters).toBeUndefined()
    expect(ops[0]!.clips).toHaveLength(1)
    expect(ops[0]!.groups).toMatchObject([{ key: 'g', filters: [['blur', 6]], clips: [] }])
  })

  it('one picture takes the looks of all its groups where the order does not show', () => {
    const one = (g: MotionFrame, a: MotionFrame) => keys(opsOf([['g', 'a']], { g, a }).ops)[0]
    expect(one({ blur: 6 }, { x: 5 })).toEqual([])
    expect(one({ inset: [10, 10, 10, 10] }, { blur: 6 })).toEqual([])
    expect(one({ opacity: 0.5, bright: 1.2 }, { inset: [10, 10, 10, 10] })).toEqual([])
  })

  it('several pictures in a group are blurred, faded and masked together, else drawn apart', () => {
    const two = (g: MotionFrame) =>
      keys(
        opsOf(
          [
            ['g', 'a'],
            ['g', 'b'],
          ],
          { g, a: {}, b: {} },
        ).ops,
      )
    for (const g of [{ blur: 6 }, { opacity: 0.5 }, { spot: [9, 50, 50, 0] as never }])
      expect(two(g)).toEqual([['g'], ['g']])
    expect(two({ x: 5, scale: 2, inset: [10, 10, 10, 10] })).toEqual([[], []])
  })

  it('see-through parts that do not meet are faded apart, without a canvas', () => {
    const side = { b: { x: 100 }, a: {}, g: { opacity: 0.5 } }
    const two = [
      ['g', 'a'],
      ['g', 'b'],
    ]
    const { ops } = opsOf(two, side)
    expect(keys(ops)).toEqual([[], []])
    expect(ops.map((o) => o.alpha)).toEqual([0.5, 0.5])
    // a glow reaches the other
    expect(keys(opsOf(two, { ...side, a: { glow: 4 } }).ops)).toEqual([['g'], ['g']])
  })

  it('filters apply innermost first, each as long as its own target is large', () => {
    const { ops } = opsOf([['g', 'a']], { g: { blur: 6 }, a: { glow: 4, scale: 0.5 } })
    expect(ops[0]!.filters).toEqual([
      ['drop-shadow', 0, 0, 2, '#ffffff'],
      ['blur', 6],
    ])
  })

  it('a shadow does not show through the fading picture that casts it', () => {
    const blend = { a: { blend: 'multiply' as const } }
    const op = opsOf([['a']], { a: { hard: 8, opacity: 0.5 } }, blend).ops[0]!
    expect([op.alpha, op.filters?.length, op.blend]).toEqual([1, 1, undefined])
    expect(op.groups).toMatchObject([{ alpha: 0.5, blend: 'multiply' }])
  })

  it('a blended element mixes inside an animated group only', () => {
    const blend = { a: { blend: 'multiply' as const } }
    const moved = opsOf([['g', 'a']], { g: { x: 5 }, a: {} }, blend).ops[0]!
    expect(moved.blend).toBe('multiply')
    expect(moved.groups).toMatchObject([{ key: 'g' }])
    expect(moved.groups![0]!.blend).toBeUndefined()
    expect(opsOf([['a']], {}, blend).ops[0]!.groups).toBeUndefined()
  })

  it('a colour filter goes on the finished picture of parts that meet', () => {
    const two = [
      ['g', 'a'],
      ['g', 'b'],
    ]
    const bright = { g: { bright: 2 }, a: { opacity: 0.5 }, b: {} }
    expect(keys(opsOf(two, bright).ops)).toEqual([['g'], ['g']])
    expect(keys(opsOf(two, { ...bright, b: { x: 100 } }).ops)).toEqual([[], []])
  })

  it("a shadow falls in its element's own directions, turned with it", () => {
    const cast = (over: Partial<TargetGeom>, g: MotionFrame = {}) =>
      opsOf([['g', 'a']], { g, a: { hard: 10 } }, { a: over }).ops[0]!.filters![0]!.slice(1, 4)
    const near = (got: unknown[], want: number[]) =>
      want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 6))
    near(cast({ box: rotation(90) }), [-10, 10, 0])
    near(cast({}, { rotate: 90 }), [-10, 10, 0])
    near(cast({}, { scale: 2 }), [20, 20, 0])
  })

  /** how many ops each op's run has, `still` standing and the others moving together */
  const runs = (chains: string[][], still: string, g: MotionFrame, targets = {}) => {
    const at = (t: number) => {
      const own = chains.map((c) => c.at(-1)!)
      const moves = own.map((k) => [k, k === still ? {} : { x: t - 500 }])
      const { ops } = opsOf(chains, { g, ...Object.fromEntries(moves) }, targets)
      return [{ page: 0, ops }]
    }
    const scene = at(500)
    blurScene(scene, 500, { open: 16, samples: 8 }, at, {
      rect: () => rect,
      still: () => false,
      scale: () => 1,
      size: () => [400, 200],
    })
    return scene[0]!.ops.map((o) => o.trail?.count)
  }

  it('a motion-blurred run does not leave the group it starts in', () => {
    expect(runs([['g', 'a'], ['g', 'b'], ['c']], 'a', { opacity: 0.5 })).toEqual([undefined, 1, 1])
  })

  it('a motion-blurred run does not end inside a group it did not start in', () => {
    const chains = [['c'], ['g', 'a'], ['g', 'b']]
    expect(runs(chains, 'b', { opacity: 0.5 })).toEqual([1, 1, undefined])
    expect(runs(chains, '', { opacity: 0.5 })).toEqual([3, undefined, undefined])
  })

  it('a blended picture that fades under its shadow is not motion-blurred', () => {
    const blend = { a: { blend: 'multiply' as const } }
    const at = (t: number) => {
      const { ops } = opsOf([['a']], { a: { x: t - 500, hard: 8, opacity: 0.5 } }, blend)
      return [{ page: 0, ops }]
    }
    const scene = at(500)
    const layers = { rect: () => rect, still: () => false, scale: () => 1 }
    const size = (): [number, number] => [400, 200]
    expect(blurScene(scene, 500, { open: 16, samples: 8 }, at, { ...layers, size })).toBe(0)
  })
})

/** what each canvas is asked to draw: canvas, picture, filter, opacity, its clips since a save */
function drawn(meta: PageMeta, ops: DrawOp[]) {
  const log: string[] = []
  const sizes: Record<string, [number, number]> = {}
  const context = (name: string) => {
    let state = { filter: 'none', globalAlpha: 1, globalCompositeOperation: 'source-over' }
    const stack: (typeof state)[] = []
    return new Proxy({} as Record<string, unknown>, {
      get: (_, key) => {
        if (key === 'canvas') return { width: 400, height: 200 }
        if (key === 'save') return () => stack.push({ ...state })
        if (key === 'restore') return () => (state = stack.pop()!)
        if (key === 'drawImage')
          return (image: { name: string }) =>
            log.push(`${name} < ${image.name} ${state.filter} ${state.globalAlpha}`)
        if (key in state) return state[key as keyof typeof state]
        return () => {}
      },
      set: (_, key, v) => Object.assign(state, { [key]: v }) && true,
    }) as unknown as Ctx2D
  }
  const page: DrawnPage = {
    meta,
    layers: meta.layers.map((_, i) => ({
      picture: { image: { name: `picture${i}` } as unknown as CanvasImageSource, rect },
    })),
    placement: { scale: 1, x: 0, y: 0 },
  }
  const made = new Map<string, { canvas: CanvasImageSource; ctx: Ctx2D }>()
  drawFrame(
    context('frame'),
    [{ page: 0, ops }],
    () => page,
    (name, w = 0, h = 0) => {
      sizes[name] = [w, h]
      if (!made.has(name))
        made.set(name, { canvas: { name } as unknown as CanvasImageSource, ctx: context(name) })
      return made.get(name)!
    },
  )
  return { log, sizes }
}

describe('drawing a group', () => {
  it('nested groups are drawn inside out, each filter once', () => {
    const { meta, ops } = opsOf(
      [
        ['g', 'h', 'a'],
        ['g', 'h', 'b'],
        ['g', 'c'],
      ],
      {
        g: { blur: 8 },
        h: { opacity: 0.5 },
      },
    )
    expect(drawn(meta, ops).log).toEqual([
      'group-1 < picture0 none 1',
      'group-1 < picture1 none 1',
      'group-0 < group-1 none 0.5',
      'group-0 < picture2 none 1',
      'frame < group-0 blur(8px) 1',
    ])
  })

  it('what lies outside the frame is blurred into it', () => {
    const { meta, ops } = opsOf(
      [
        ['g', 'a'],
        ['g', 'b'],
      ],
      { g: { blur: 10, x: -90 }, a: {}, b: {} },
    )
    // the pictures reach from -90 to 10, the blur 30 px past the frame's edge
    expect(drawn(meta, ops).sizes['group-0']).toEqual([30 + 10 + 2, 100 + 2 * 2])
  })

  it("a group's canvas holds the trails of what moves in it", () => {
    const still = { g: { opacity: 0.5 }, a: { x: 100 }, b: { x: 100 } }
    const { meta, ops } = opsOf(
      [
        ['g', 'a'],
        ['g', 'b'],
      ],
      still,
    )
    ops[0]!.trail = { count: 1, moves: [translate(-14, 0), translate(14, 0)], smear: 3 }
    // 14 px and three times the smear on both sides, and 2 px of room
    expect(drawn(meta, ops).sizes['group-0']![0]).toBe(100 + 2 * (14 + 9 + 2))
  })

  it('a run inside a group is drawn on its canvas, a run around a group once', () => {
    const { meta, ops } = opsOf(
      [
        ['g', 'a'],
        ['g', 'b'],
      ],
      { g: { opacity: 0.5 }, a: {}, b: {} },
    )
    const trail = (count: number) => ({ count, moves: [translate(-4, 0), translate(4, 0)] })
    const inside = drawn(meta, [{ ...ops[0]!, trail: trail(1) }, ops[1]!]).log
    expect(inside.at(-1)).toBe('frame < group-0 none 0.5')
    expect(inside.filter((l) => l.startsWith('group-0'))).toHaveLength(2)
    const around = drawn(meta, [{ ...ops[0]!, trail: trail(2) }, ops[1]!]).log
    expect(around).toEqual([
      'group-0 < picture0 none 1',
      'group-0 < picture1 none 1',
      'run < group-0 none 0.5',
      'blur < run none 0.5',
      'blur < run none 0.5',
      'frame < blur none 1',
    ])
  })
})
