// SPDX-License-Identifier: Apache-2.0
// Never lists (docs/spec/stylepick.md 4.5).
import { mkdtempSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ITEMS, type Item, type ItemOption } from '../src/items/types'
import { ROOT, readJson } from '../tools/lib/data'
import { loadItem } from '../tools/lib/items'
import { breaks, checkNever, readNever } from '../tools/lib/never'

const styles = readJson<{ id: string }[]>('data/styles.json')
const defaults = readJson<Record<string, Partial<Record<Item, string[]>>>>('data/defaults.json')
const never = readNever(ROOT)

/** every option of an item, the styles' own colours included */
function optionsOf(item: Item): Map<string, ItemOption<unknown>> {
  const all = loadItem<unknown>(item, ROOT) ?? []
  if (item === 'colour')
    all.push(...readJson<ItemOption<unknown>[]>('data/items/style-colours.json'))
  return new Map(all.map((o) => [o.id, o]))
}

describe('never lists', () => {
  test("no style's defaults or offered options use a never item or flag", () => {
    const bad: string[] = []
    for (const item of ITEMS) {
      const options = optionsOf(item)
      for (const [style, list] of Object.entries(never))
        for (const id of defaults[style]?.[item] ?? []) {
          const why = breaks(item, options.get(id)!, list)
          if (why) bad.push(`${style} ${item} ${id}: ${why}`)
        }
    }
    expect(bad).toEqual([])
  })

  test('never lists name known styles and options', () => {
    expect(
      checkNever(
        ROOT,
        styles.map((s) => s.id),
      ),
    ).toEqual([])
    expect(Object.keys(never).length).toBeGreaterThanOrEqual(60)
  })

  test('an empty or missing never list allows everything', () => {
    const glass = optionsOf('shapes').get('glass')!
    expect(breaks('shapes', glass, undefined)).toBeUndefined()
    expect(breaks('shapes', glass, {})).toBeUndefined()
    // a package without the file has no lists, and an empty record passes the validator
    const root = mkdtempSync(join(tmpdir(), 'never-'))
    expect(readNever(root)).toEqual({})
    mkdirSync(join(root, 'data/items'), { recursive: true })
    cpSync(join(ROOT, 'data/items/style-colours.json'), join(root, 'data/items/style-colours.json'))
    writeFileSync(join(root, 'data/never.json'), JSON.stringify({ never: { swiss: {} } }))
    expect(checkNever(root, ['swiss'])).toEqual([])
    writeFileSync(
      join(root, 'data/never.json'),
      JSON.stringify({ never: { nope: { flags: ['sparkle'], shapes: ['x'] } } }),
    )
    expect(checkNever(root, ['swiss']).map((i) => i.message)).toEqual([
      'unknown style nope',
      'nope: unknown flag sparkle',
      'nope shapes: unknown option x',
    ])
  })

  test('never flags read the option values', () => {
    const shapes = optionsOf('shapes')
    expect(breaks('shapes', shapes.get('card-shadow')!, { flags: ['shadow'] })).toBe('shadow')
    expect(breaks('shapes', shapes.get('brutal')!, { flags: ['soft-shadow'] })).toBeUndefined()
    expect(breaks('shapes', shapes.get('glass')!, { flags: ['soft-shadow'] })).toBe('soft-shadow')
    expect(breaks('shapes', shapes.get('soft')!, { maxRadius: 0.02 })).toBe('radius')
    expect(breaks('shapes', shapes.get('square')!, { maxRadius: 0.02 })).toBeUndefined()
    // a circle is not a rounded corner; a rounded rectangle or a pill still is
    const circle = { id: 'o', values: { radius: 0.5, mask: 'circle', radii: { card: 0 } } }
    expect(breaks('shapes', circle, { maxRadius: 0.02 })).toBeUndefined()
    expect(breaks('shapes', shapes.get('pill')!, { maxRadius: 0.02 })).toBe('radius')
    const roundCard = { id: 'c', values: { radius: 0.5, mask: 'circle', radii: { card: 0.1 } } }
    expect(breaks('shapes', roundCard, { maxRadius: 0.02 })).toBe('radius')
    // a circle option's card radius counts like any card's; controls keep their own corners
    const roundCircleCard = {
      id: 'r',
      values: { radius: 0.5, mask: 'circle', radii: { card: 0.5 } },
    }
    expect(breaks('shapes', roundCircleCard, { maxRadius: 0.02 })).toBe('radius')
    expect(breaks('shapes', shapes.get('crisp')!, { maxRadius: 0.02 })).toBeUndefined()
    expect(breaks('shapes', shapes.get('circle-frame')!, { maxRadius: 0 })).toBeUndefined()
    // a shaped picture mask draws no corner, a card still takes `radius`
    const hex = { id: 'h', values: { radius: 0.1, mask: 'hexagon' } }
    expect(breaks('shapes', hex, { maxRadius: 0.02 })).toBe('radius')
    // a corner mask draws its corner on pictures, as the style check reads it (MASK_CORNERS)
    expect(breaks('shapes', shapes.get('pill')!, { maxRadius: 0.08 })).toBe('radius')
    expect(breaks('shapes', shapes.get('squircle')!, { maxRadius: 0.2 })).toBe('radius')
    expect(breaks('shapes', shapes.get('squircle')!, { maxRadius: 0.22 })).toBeUndefined()
    const hexSquare = { id: 's', values: { radius: 0.5, mask: 'hexagon', radii: { card: 0 } } }
    expect(breaks('shapes', hexSquare, { maxRadius: 0 })).toBeUndefined()
    expect(breaks('lines', optionsOf('lines').get('neon')!, { flags: ['glow'] })).toBe('glow')
    expect(breaks('shapes', shapes.get('hexagon')!, { shapes: ['hexagon'] })).toBe('listed')
    const green = { id: 'g', values: { light: { primary: '#1F8A3B' }, dark: {} } }
    expect(breaks('colour', green, { hues: ['green'] })).toMatch(/green/)
    expect(breaks('colour', green, { hues: ['blue'] })).toBeUndefined()
  })
})
