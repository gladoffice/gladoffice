// SPDX-License-Identifier: MIT
// Limbs in motion (docs/spec/svg-asset-library.md, 13): the scan finds a joint bent backwards,
// a joint pulled apart and a keyframe jump, and leaves a natural motion alone.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetElements } from '@gladoffice/artboard/media/svg-asset-native'
import { figureLimbs, uprightProps } from '../tools/arm-scan'

const SVG = readFileSync(
  new URL(
    '../../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg',
    import.meta.url,
  ),
  'utf8',
)
type Bone = { name?: string; animation?: unknown; [k: string]: unknown }

/** the walker as the converter inserts it, with keyframes on the named bones */
function walker(moves: Record<string, Record<string, number>[]>) {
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
