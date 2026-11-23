// SPDX-License-Identifier: MIT
// Limbs in motion (docs/spec/svg-asset-library.md, 13): the scan finds a joint bent backwards,
// a joint pulled apart and a keyframe jump, and leaves a natural motion alone.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { figureLimbs, joinSplitBones, rejoinLimbs, uprightProps } from '../tools/arm-scan'

const SVG = readFileSync(
  new URL(
    '../../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg',
    import.meta.url,
  ),
  'utf8',
)
type Bone = { name?: string; animation?: unknown; [k: string]: unknown }

/** the walker as the converter inserts it, with keyframes on the named bones */
function walker(moves: Record<string, Record<string, number | string>[]>) {
  const g = { ...assetElements(SVG, { width: 300 }).group, id: 'w' } as unknown as {
    children: Bone[]
    assetRig: unknown
  }
  for (const c of g.children)
    if (typeof c.name === 'string' && moves[c.name])
      c.animation = {
        effect: 'keyframes',
        duration: 1000,
        delay: 0,
        trigger: 'auto',
        params: { kf: JSON.stringify(moves[c.name]) },
      }
  return g as never
}
const kinds = (hits: { kind: string; bone: string }[]) => hits.map((h) => `${h.kind} ${h.bone}`)

describe('limbs in motion', () => {
  it('an elbow folded the wrong way is bent backwards', () => {
    const hits = figureLimbs(
      walker({
        'forearm-r': [
          { offset: 0, rotate: 0 },
          { offset: 1, rotate: 50 },
        ],
      }),
      'side',
    )
    expect(kinds(hits)).toContain('backwards forearm-r')
  })

  it('a forearm moved off its elbow is a joint pulled apart', () => {
    const hits = figureLimbs(
      walker({
        'forearm-r': [
          { offset: 0, x: 0 },
          { offset: 1, x: 40 },
        ],
      }),
      'side',
    )
    expect(kinds(hits)).toContain('gap forearm-r')
  })

  it("a hand reaching past the sides of its layer's inset clip is clipped; a polygon clip open to the sides is not", () => {
    // the near-arm layer of a figure behind a table: the box cut below the table top; an
    // inset also ends at the figure's narrow box, so a hand reaching forward vanished
    const reach = {
      'upper-arm-r': [
        { offset: 0, rotate: 0 },
        { offset: 1, rotate: -90 },
      ],
      'forearm-r': [
        { offset: 0, rotate: 0 },
        { offset: 1, rotate: -90 },
      ],
      'hand-r': [
        { offset: 0, rotate: 0 },
        { offset: 1, rotate: -90 },
      ],
    }
    const clipped = (clip: Record<string, unknown>) => {
      const g = walker(reach) as { children: Bone[]; animations?: unknown }
      rejoinLimbs(g as never)
      g.animations = [
        {
          effect: 'keyframes',
          duration: 1000,
          delay: 0,
          trigger: 'auto',
          params: {
            kf: JSON.stringify([
              { offset: 0, ...clip },
              { offset: 1, ...clip },
            ]),
          },
        },
      ]
      return kinds(figureLimbs(g as never, 'side'))
    }
    expect(clipped({ inset: [0, 0, 40, 0] })).toContain('clipped hand-r')
    expect(clipped({ polygon: [-100, -100, 200, -100, 200, 60, -100, 60] })).not.toContain(
      'clipped hand-r',
    )
  })

  it('neighbouring keyframes that turn a bone by more than 60 degrees are a jump', () => {
    const hits = figureLimbs(
      walker({
        head: [
          { offset: 0, rotate: 0 },
          { offset: 0.5, rotate: 80 },
          { offset: 1, rotate: 0 },
        ],
      }),
      'side',
    )
    expect(kinds(hits)).toContain('jump head')
  })

  it('a natural motion is left alone', () => {
    const nod = [
      { offset: 0, rotate: 0 },
      { offset: 0.5, rotate: 8 },
      { offset: 1, rotate: 0 },
    ]
    expect(figureLimbs(walker({ head: nod }), 'side')).toEqual([])
  })

  it('a bone drawn in two groups that move apart is split, and joining them mends it', () => {
    // the soccer player's sock is a second shin group; a kick that moves one of them leaves the
    // other where it was (video-club-awards-night-g35324)
    const kick = [
      { offset: 0, rotate: 0, x: 0, y: 0 },
      { offset: 1, rotate: 60, x: 10, y: -5 },
    ]
    const g = walker({ 'shin-r': kick, 'foot-r': kick }) as unknown as {
      children: Bone[]
      [k: string]: unknown
    }
    const i = g.children.findIndex((c) => c.name === 'shin-r')
    const shin = g.children[i]!
    // the sock: the shin's lower half, its own group with the shin's pivot in its own box
    const [y, h] = [shin.y, shin.height] as number[]
    const pivot = shin.pivot as number[]
    const sock = {
      ...shin,
      id: `${String(shin.id)}-2`,
      y: y + h / 2,
      height: h / 2,
      pivot: [pivot[0]!, (((pivot[1]! / 100) * h - h / 2) / (h / 2)) * 100],
      animation: undefined,
    }
    g.children.splice(i + 1, 0, sock)
    expect(kinds(figureLimbs(g as never, 'side'))).toContain('split shin-r')
    const t = { id: 't', pages: [{ elements: [g] }] }
    expect(joinSplitBones(t)).toHaveLength(1)
    expect(kinds(figureLimbs(g as never, 'side'))).not.toContain('split shin-r')
  })

  it('a forearm pulled off a swinging upper arm is joined again along the swing', () => {
    // a stroke: the upper arm swings 190 degrees, the forearm's moves are right only at the
    // keyframes, so between them it leaves the elbow (the swimmer, video-club-awards-night-g35324)
    const swing = (r: number): Record<string, number | string>[] => [
      { offset: 0, rotate: 0, x: 0, y: 0, ease: 'glide' },
      { offset: 0.5, rotate: -160 + r, x: 0, y: 0, ease: 'glide' },
      { offset: 1, rotate: 30 + r, x: 0, y: 0 },
    ]
    const g = walker({ 'upper-arm-r': swing(0), 'forearm-r': swing(-10), 'hand-r': swing(-10) })
    expect(kinds(figureLimbs(g, 'side'))).toContain('gap forearm-r')
    expect(rejoinLimbs(g)).toEqual(['forearm-r', 'hand-r'])
    const after = figureLimbs(g, 'side').filter((h) => h.kind === 'gap')
    expect(after).toEqual([])
    const kids = (g as unknown as { children: Bone[] }).children
    const kf = (b: string) =>
      JSON.parse(
        (kids.find((c) => c.name === b)!.animation as { params: { kf: string } }).params.kf,
      )
    expect(kf('forearm-r').length).toBeLessThanOrEqual(64)
    // the upper arm keeps its keyframes; the forearm keeps its turns at its own keyframes
    expect(kf('upper-arm-r')).toEqual(swing(0))
    expect(kf('forearm-r').find((k: { offset: number }) => k.offset === 0.5).rotate).toBe(-170)
  })

  it('a re-joined limb keeps its own turns and scale exactly; only the new moves are rounded', () => {
    const g = walker({
      'forearm-r': [
        { offset: 0, x: 60, rotate: 12.345, scale: 0.94 },
        { offset: 1, x: 60, rotate: -7.891, scale: 0.97 },
      ],
    })
    expect(rejoinLimbs(g)).toContain('forearm-r')
    const kids = (g as unknown as { children: Bone[] }).children
    const kf = JSON.parse(
      (kids.find((c) => c.name === 'forearm-r')!.animation as { params: { kf: string } }).params
        .kf,
    ) as { offset: number; rotate: number; scale: number; x: number }[]
    expect(kf[0]).toMatchObject({ offset: 0, rotate: 12.345, scale: 0.94 })
    expect(kf.at(-1)).toMatchObject({ offset: 1, rotate: -7.891, scale: 0.97 })
    expect(kf[0]!.x).not.toBe(60)
  })

  it('a held tote or cup is kept upright as the hand turns, and a phone turns with it', () => {
    const turn = JSON.stringify([
      { offset: 0, rotate: 0, x: 0 },
      { offset: 1, rotate: 60, x: 5 },
    ])
    const prop = (name: string) => ({
      id: name,
      type: 'group',
      name,
      animation: { effect: 'keyframes', params: { kf: turn } },
    })
    const t = { id: 't', pages: [{ elements: [prop('x-tote'), prop('x-cup'), prop('x-phone')] }] }
    expect(uprightProps(t)).toHaveLength(2)
    const kf = (i: number) => JSON.parse(t.pages[0]!.elements[i]!.animation.params.kf)
    expect(kf(0)).toEqual([
      { offset: 0, rotate: 0, x: 0 },
      { offset: 1, rotate: 0, x: 5 },
    ])
    expect(kf(2)[1].rotate).toBe(60)
  })
})
