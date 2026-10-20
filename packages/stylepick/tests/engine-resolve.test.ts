// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { resolveStyle } from '../src/engine/resolve'
import { ITEMS, type Item } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { checkShapes } from '../tools/lib/item-checks'

const defaults = readJson<Record<string, Record<Item, string[]>>>('data/defaults.json')
const fontIds = readJson<{ id: string }[]>('data/items/fonts.json').map((o) => o.id)

describe('resolveStyle', () => {
  it('takes every item from the style defaults, colour from the style itself', () => {
    const s = resolveStyle('ukiyo-e')
    expect(Object.keys(s.items).sort()).toEqual([...ITEMS].sort())
    for (const item of ITEMS) expect(s.items[item]).toBe(defaults['ukiyo-e']![item]![0])
    expect(s.items.colour).toBe('from-style:ukiyo-e')
    expect(s.id).toBe('ukiyo-e')
    expect(s.name.en).toBeTruthy()
    expect(s.version).toBeGreaterThan(0)
    expect(s.values.colour.light.ground).toMatch(/^#[0-9a-f]{6}$/i)
    expect(s.values.fonts.heading.family).toBeTruthy()
  })

  it('replaces only the overridden item', () => {
    const base = resolveStyle('ukiyo-e')
    const other = fontIds.find((id) => id !== base.items.fonts)!
    const tuned = resolveStyle('ukiyo-e', { fonts: other })
    expect(tuned.items).toEqual({ ...base.items, fonts: other })
    expect(tuned.values.colour).toEqual(base.values.colour)
  })

  it('names the id in its errors', () => {
    expect(() => resolveStyle('no-such-style')).toThrow(/no-such-style/)
    expect(() => resolveStyle('ukiyo-e', { sparkle: 'x' } as never)).toThrow(/sparkle/)
    expect(() => resolveStyle('ukiyo-e', { fonts: 'no-such-font' })).toThrow(/no-such-font/)
  })

  it('resolves an unknown style when all eleven items are given', () => {
    const items = resolveStyle('ukiyo-e').items
    expect(resolveStyle('my-own', items).items).toEqual(items)
  })

  it('resolves every style in the defaults', () => {
    for (const id of Object.keys(defaults)) expect(resolveStyle(id).id).toBe(id)
  })

  it('is deterministic', () => {
    expect(resolveStyle('bauhaus')).toEqual(resolveStyle('bauhaus'))
  })
})

describe('shape options', () => {
  it('must carry radius', () => {
    const messages: string[] = []
    checkShapes({ mask: 'heart' }, (m) => messages.push(m))
    expect(messages.join()).toMatch(/radius/)
  })
})
