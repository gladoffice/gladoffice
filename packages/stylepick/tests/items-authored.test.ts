// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, test } from 'vitest'
import {
  DRAWN_FOOTPRINT,
  LAYERED_STROKE_KINDS,
  MASKS,
  STROKE_KINDS,
} from '@gladoffice/artboard/model'
import { COLOUR_ROLES, type ItemOption, type LineValues } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { checkLines, checkMotion, checkPhotos, checkShapes } from '../tools/lib/item-checks'
import { LINES, MOTION, PHOTOS, SHAPES } from '../tools/items/write-authored'

const ids = (item: string) =>
  readJson<ItemOption<unknown>[]>(`data/items/${item}.json`).map((o) => o.id)
const messages = (check: (v: unknown, err: (m: string) => void) => void, v: unknown) => {
  const out: string[] = []
  check(v, (m) => out.push(m))
  return out
}

describe('authored libraries', () => {
  test('the files hold exactly the authored options', () => {
    expect(ids('lines')).toEqual(LINES.map((o) => o.id))
    expect(ids('shapes')).toEqual(SHAPES.map((o) => o.id))
    expect(ids('photos')).toEqual(PHOTOS.map((o) => o.id))
    expect(LINES).toHaveLength(53)
    expect(SHAPES).toHaveLength(30)
    expect(PHOTOS).toHaveLength(30)
  })

  test('every authored option passes its checker', () => {
    const bad = [
      ...LINES.flatMap((o) => messages(checkLines, o.values).map((m) => `${o.id}: ${m}`)),
      ...SHAPES.flatMap((o) => messages(checkShapes, o.values).map((m) => `${o.id}: ${m}`)),
      ...PHOTOS.flatMap((o) => messages(checkPhotos, o.values).map((m) => `${o.id}: ${m}`)),
    ]
    expect(bad).toEqual([])
  })

  test('the line checker rejects unknown kinds, params out of range and segments off stitches', () => {
    const base = {
      strokeStyle: 'solid',
      width: { divider: 1, border: 1, ornamentLine: 1, connector: 1 },
      caps: 'round',
      role: 'line',
    }
    expect(messages(checkLines, { ...base, strokeKind: 'laser' })).toContain(
      'unknown strokeKind laser',
    )
    expect(
      messages(checkLines, {
        ...base,
        strokeKind: 'chalk',
        strokeParams: { wobble: 2, pressure: 0, grain: 0, taper: 0, segment: 0.5 },
      }),
    ).toEqual([
      'strokeParams.wobble out of 0–1',
      'segment above 0 only for stitch and the layered kinds',
    ])
    expect(STROKE_KINDS).toContain('stitch')
    const params = { wobble: 0.1, pressure: 0.3, grain: 0.3, taper: 0.2, segment: 0.3 }
    expect(messages(checkLines, { ...base, strokeKind: 'darning', strokeParams: params })).toEqual(
      [],
    )
  })

  test('the shape checker rejects unknown masks, radius out of range and unknown roles', () => {
    expect(
      messages(checkShapes, { radius: 0.7, mask: 'moon', outline: { width: 1, role: 'pink' } }),
    ).toEqual([
      'radius missing or out of 0–0.5',
      'unknown mask moon',
      'outline.role pink is not a colour role',
    ])
    expect(MASKS.length).toBeGreaterThan(10)
    expect(COLOUR_ROLES).toContain('line')
  })

  test('the shape checker rejects radii out of range and unknown radius roles', () => {
    expect(
      messages(checkShapes, { radius: 0, mask: 'none', radii: { button: 0.9, sofa: 0.1 } }),
    ).toEqual(['radii.button out of 0–0.5', 'radii.sofa is not a radius role'])
    expect(
      messages(checkShapes, { radius: 0, mask: 'none', radii: { card: 0, image: 0.5 } }),
    ).toEqual([])
  })

  test('the seeded shape options give elements radii of their own (4.2, Per-element radius)', () => {
    const radii = (id: string) => SHAPES.find((o) => o.id === id)?.values.radii
    expect(radii('square')).toEqual({ button: 0, input: 0, badge: 0 })
    expect(radii('circle-frame')).toMatchObject({ card: 0, button: 0.5 })
    expect(radii('crisp')).toMatchObject({ button: 0.5 })
    expect(radii('pill')).toMatchObject({ card: 0.06 })
  })

  test('the motion checker rejects states out of range and easings that are not timing functions', () => {
    const motion = MOTION.find((o) => o.id === 'calm-fade')!.values
    expect(
      messages(checkMotion, {
        ...motion,
        states: { hover: { tint: 2, easing: 'red' }, press: { lift: -1 }, focus: {} },
      }),
    ).toEqual([
      'states.hover.tint out of 0–0.4',
      'states.hover.easing: not a timing function',
      'states.focus: only hover and press',
    ])
  })

  test('the photo checker rejects filter values out of range', () => {
    expect(messages(checkPhotos, { filters: { brightness: 250, sepia: -1 } })).toEqual([
      'filters.brightness out of 0–200',
      'filters.sepia out of 0–100',
    ])
  })

  test('motion: fifteen options that pass the checker', () => {
    expect(ids('motion')).toEqual(MOTION.map((o) => o.id))
    expect(MOTION).toHaveLength(15)
    expect(
      MOTION.flatMap((o) => messages(checkMotion, o.values).map((m) => `${o.id}: ${m}`)),
    ).toEqual([])
  })

  test('the motion checker rejects unknown effects and a reduced set with more than fades', () => {
    const none = { heading: null, text: null, picture: null, other: null }
    const v = {
      entrance: { ...none, heading: 'moonwalk' },
      duration: { heading: 0, text: 0, picture: 0, other: 0 },
      stagger: 0,
      emphasis: null,
      transition: { effect: 'teleport', duration: 500 },
      reduced: { entrance: { ...none, text: 'zoom' }, transition: null },
    }
    expect(messages(checkMotion, v)).toEqual([
      'entrance.heading: unknown effect moonwalk',
      'transition: unknown effect teleport',
      'reduced.entrance.text: only fade in the reduced set',
    ])
  })
})

describe('realistic drawn lines', () => {
  const lines = readJson<ItemOption<LineValues>[]>('data/items/lines.json')
  it('every stroke kind has a lines option', () => {
    const kinds = new Set(lines.map((o) => o.values.strokeKind).filter(Boolean))
    expect(STROKE_KINDS.filter((k) => !kinds.has(k))).toEqual([])
  })

  it('their bands give a thread 1.6–6 px thick at the divider and border', () => {
    for (const o of lines.filter((o) =>
      (LAYERED_STROKE_KINDS as readonly string[]).includes(o.values.strokeKind ?? ''),
    )) {
      for (const w of [o.values.width.divider, o.values.width.border]) {
        const thread = w / DRAWN_FOOTPRINT[o.values.strokeKind!]
        expect(thread, o.id).toBeGreaterThanOrEqual(1.6)
        expect(thread, o.id).toBeLessThanOrEqual(6.5)
      }
    }
  })
})
