// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { effectRow } from './catalogue'
import { turnRow } from './catalogue-turn'
import { parseKeyframes } from './effects/keyframes'
import { isTurn, turnValues, withDepth, withHinge, withTurn } from './turn3d'

const title = [
  { offset: 0, ry: 56, rotate: -22, perspective: 950, opacity: 0 },
  { offset: 0.55, ry: 19, rotate: -8, perspective: 950, opacity: 1 },
  { offset: 1, ry: 0, rotate: 0, perspective: 950, opacity: 1 },
]
const params = { kf: JSON.stringify(title), origin: '50 -40', seed: 3 }

it('a step with a turn is a 3D turn step; one without is not', () => {
  expect(isTurn(params.kf)).toBe(true)
  expect(isTurn([{ offset: 0 }, { offset: 0.7, rx: -0.0001 }])).toBe(true)
  expect(isTurn([{ offset: 0, ry: 0, rx: 0, rotate: -22, perspective: 950 }])).toBe(false)
  expect(isTurn('bad json')).toBe(false)
})

it('Turn multiplies every rx and ry and keeps signs and the other fields', () => {
  const keys = [title[0]!, { ...title[1]!, rx: -80, ease: 'ease-out' }, title[2]!]
  const original = { ...params, kf: JSON.stringify(keys) }
  const changed = withTurn(original, 20)
  expect(parseKeyframes(changed.kf)).toEqual([
    { ...keys[0], ry: 14 },
    { ...keys[1], ry: 4.75, rx: -20 },
    keys[2],
  ])
  expect(changed).toMatchObject({ origin: params.origin, seed: 3 })
  expect(original.kf).toBe(JSON.stringify(keys))
})

it('Depth writes perspective on every keyframe and the rest removes it', () => {
  const keys = [{ offset: 0, ry: -14 }, ...title.slice(1)]
  const original = { ...params, kf: JSON.stringify(keys) }
  expect(turnValues(original).depth).toBe(950)
  const changed = withDepth(original, 800)
  expect(parseKeyframes(changed.kf)).toEqual(keys.map((k) => ({ ...k, perspective: 800 })))
  for (const rest of [undefined, 1600]) {
    const reset = withDepth(changed, rest)
    expect(parseKeyframes(reset.kf)).toEqual(
      parseKeyframes(original.kf).map(({ perspective: _depth, ...k }) => k),
    )
    expect(turnValues(reset).depth).toBe(1600)
  }
})

it('Hinge writes origin and the centre removes it; an unknown origin is kept as Custom', () => {
  const hingeOptions = (value: string) => {
    const p = turnRow(effectRow('keyframes')!, value).params!.find((p) => p.key === 'hinge')!
    return p.control === 'choice' ? p.options : []
  }
  const custom = turnValues({ ...params, origin: '  50.0  -40 ' }).hinge
  expect(custom).toBe('50 -40')
  expect(hingeOptions(custom)).toEqual([
    ...hingeOptions('50 50'),
    { label: 'Custom', value: '50 -40' },
  ])
  expect(hingeOptions('50 50')).toHaveLength(5)
  const top = withHinge(params, '50 0')
  expect(top.origin).toBe('50 0')
  expect(parseKeyframes(top.kf)).toEqual(title)
  for (const centre of [undefined, '50 50'])
    expect(withHinge(top, centre)).not.toHaveProperty('origin')
})

it('Turn, Depth and Hinge read back what they wrote', () => {
  expect(turnValues({ kf: JSON.stringify([{ offset: 1, rx: -18.12345 }]) })).toEqual({
    turn: 18.123,
    depth: 1600,
    hinge: '50 50',
  })
  const changed = withHinge(withDepth(withTurn(params, 30), 1200), '100 50')
  expect(turnValues(changed)).toEqual({ turn: 30, depth: 1200, hinge: '100 50' })
})
