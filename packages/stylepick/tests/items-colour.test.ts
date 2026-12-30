// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hueFamily } from '@gladoffice/artboard/agent/style-never'
import { describe, expect, it, test } from 'vitest'
import { contrast, hexToOklch, luminance } from '../src/core/color'
import { rolesFromPalette, type ColourValues } from '../src/items/colour'
import { colourFromStyle, coloursFromStyles, styleSwatches } from '../tools/lib/colour'
import { COLOUR_ROLES, type ItemOption } from '../src/items/types'
import { ROOT, readJson } from '../tools/lib/data'
import { checkColour } from '../tools/lib/item-checks'

const options = readJson<ItemOption<ColourValues>[]>('data/items/colour.json')
const palettes = readJson<{ palettes: { id: string }[] }>('data/palettes.json').palettes

const readable = (v: ColourValues) =>
  (['light', 'dark'] as const).every(
    (set) =>
      contrast(v[set].text, v[set].ground) >= 4.5 && contrast(v[set].muted, v[set].ground) >= 3,
  )

describe('colour library', () => {
  test('has one option per byeskills palette, then the vivid ones and the greys', () => {
    expect(
      options.map((o) => o.id).filter((id) => !/^(vivid-(bright|deep)|neutral)-/.test(id)),
    ).toEqual(palettes.map((p) => p.id))
  })

  test('text and muted text are readable in the light and the dark set', () => {
    expect(options.filter((o) => !readable(o.values)).map((o) => o.id)).toEqual([])
  })

  test('a grey palette is grey in every role of both sets', () => {
    const greys = options.filter((o) => o.id.startsWith('neutral-'))
    expect(greys).toHaveLength(3)
    for (const { values } of greys)
      for (const set of [values.light, values.dark])
        expect(Object.values(set).filter((hex) => hueFamily(hex))).toEqual([])
  })

  test('derivation is deterministic', () => {
    const p = {
      ground: '#FBF5F3',
      panel: '#F3D9DC',
      text: '#3B2F33',
      primary: '#E58FA3',
      secondary: '#8DB580',
    }
    expect(rolesFromPalette(p, 'triadic')).toEqual(rolesFromPalette(p, 'triadic'))
  })

  test("a style's own colours come from its pictures and are readable", () => {
    const o = colourFromStyle('ukiyo-e', ROOT)
    expect(o.id).toBe('from-style:ukiyo-e')
    expect(readable(o.values)).toBe(true)
  })

  test('the checker rejects a non-hex value and a missing role', () => {
    const errors: string[] = []
    const roles = {
      ...Object.fromEntries(COLOUR_ROLES.map((r) => [r, '#000000'])),
      ground: '#ffffff',
      muted: '#555555',
    }
    checkColour({ light: { ...roles, text: 'red' }, dark: { ...roles, line: undefined } }, (m) =>
      errors.push(m),
    )
    expect(errors).toEqual(['light.text is not a hex colour', 'dark.line is not a hex colour'])
  })

  test('the checker rejects unreadable text and muted text', () => {
    const errors: string[] = []
    const set = {
      ...Object.fromEntries(COLOUR_ROLES.map((r) => [r, '#000000'])),
      ground: '#5d7ba3',
      text: '#e8f2ff',
      muted: '#050b13',
    }
    checkColour({ light: set, dark: { ...set, muted: '#5a78a0' } }, (m) => errors.push(m))
    expect(errors).toEqual([
      'light text on ground is below 4.5:1',
      'dark text on ground is below 4.5:1',
      'dark muted on ground is below 3:1',
    ])
  })

  test('every style has its own readable palette', () => {
    const own = readJson<ItemOption<ColourValues>[]>('data/items/style-colours.json')
    const styles = readJson<{ id: string }[]>('data/styles.json')
    expect(own.map((o) => o.id).sort()).toEqual(styles.map((s) => `from-style:${s.id}`).sort())
    expect(own.filter((o) => !readable(o.values)).map((o) => o.id)).toEqual([])
  })
})

describe('coloursFromStyles', () => {
  it('reads only the still and scene pictures, so person pictures leave style colours alone', () => {
    const root = mkdtempSync(join(tmpdir(), 'stylepick-colour-'))
    mkdirSync(join(root, 'stimuli'))
    const pic = (theme: string, hex: string) => ({
      id: `s--${theme}`,
      style: 's',
      theme,
      status: 'accepted',
      palette: [{ hex, area: 1 }],
    })
    const write = (pics: unknown[]) =>
      writeFileSync(join(root, 'stimuli/manifest.json'), JSON.stringify(pics))
    write([pic('still', '#204060'), pic('scene', '#E0D0B0')])
    const before = colourFromStyle('s', root)
    write([pic('still', '#204060'), pic('scene', '#E0D0B0'), pic('person', '#FF0000')])
    expect(colourFromStyle('s', root)).toEqual(before)
    expect(styleSwatches(root).get('s')).toEqual(['#204060', '#E0D0B0'])
    rmSync(root, { recursive: true })
  })
})

describe('hand-tuned style palettes (stylepick.md 4.2, Colour)', () => {
  it('a rerun of the generator writes the committed palettes, hand-tuned roles included', () => {
    const file = readJson<ItemOption<ColourValues>[]>('data/items/style-colours.json')
    const committed = new Map(file.map((o) => [o.id, o]))
    // the whole file, as build-colour.ts writes it: no palette changed, dropped, added or moved
    const ids = readJson<{ id: string }[]>('data/styles.json').map((s) => s.id)
    const regenerated = coloursFromStyles(ids, ROOT)
    const changed = regenerated.filter(
      (o) => JSON.stringify(o) !== JSON.stringify(committed.get(o.id)),
    )
    expect(changed.map((o) => o.id)).toEqual([])
    expect(JSON.stringify(regenerated, null, 1) + '\n').toBe(
      readFileSync(join(ROOT, 'data/items/style-colours.json'), 'utf8'),
    )
    const mono = committed.get('from-style:monochrome-ui')!.values.dark
    expect([mono.ground, mono.primary]).toEqual(['#0A0A0A', '#FFFFFF'])
    expect(committed.get('from-style:soft-utility-ui')!.values.light.surface).toBe('#FFFFFF')
  })
})

describe('dark sets with colour', () => {
  const all = [...options, ...readJson<ItemOption<ColourValues>[]>('data/items/style-colours.json')]
  test('no dark ground is the old near-black (designed dark palettes and dark-led styles keep theirs)', () => {
    const designed = new Set(
      readJson<{ palettes: { id: string; mode: string }[] }>('data/palettes.json')
        .palettes.filter((p) => p.mode === 'dark')
        .map((p) => p.id),
    )
    // a dark-led style (luminance <= -1) keeps the darkest colour its definition names
    for (const s of readJson<{ id: string; temperament: { luminance: number } }[]>(
      'data/styles.json',
    ))
      if (s.temperament.luminance <= -1) designed.add(`from-style:${s.id}`)
    // hand-tuned: the definition's dark look is a black ground (stylepick.md 4.2, Colour)
    designed.add('from-style:monochrome-ui')
    const grey = (hex: string) => hexToOklch(hex)[0] < 0.28 && hexToOklch(hex)[1] <= 0.021
    expect(
      all.filter((o) => !designed.has(o.id) && grey(o.values.dark.ground)).map((o) => o.id),
    ).toEqual([])
  })

  test('a red palette goes wine or brick, not black', () => {
    const red = rolesFromPalette(
      {
        ground: '#FBF5F3',
        panel: '#F3E3DF',
        text: '#2E2422',
        primary: '#B23A2B',
        secondary: '#E0A33C',
      },
      'complementary',
    )
    const [, c, h] = hexToOklch(red.dark.ground)
    const [, , hp] = hexToOklch(red.light.primary)
    expect(c).toBeGreaterThanOrEqual(0.05)
    expect(Math.min(Math.abs(h - hp), 360 - Math.abs(h - hp))).toBeLessThan(25)
  })

  test('dark sets stay readable on ground and surface, and still read as dark', () => {
    const bad = all.filter(
      ({ values: { dark: d } }) =>
        contrast(d.text, d.ground) < 4.5 ||
        contrast(d.text, d.surface) < 4.5 ||
        contrast(d.muted, d.ground) < 3 ||
        contrast(d.primary, d.ground) < 3 ||
        luminance(d.ground) >= 0.179,
    )
    expect(bad.map((o) => o.id)).toEqual([])
  })
})

describe('vivid colour options', () => {
  const vivid = options.filter((o) => /^vivid-(bright|deep)-/.test(o.id))
  test('24 options, 12 hues in a bright and a deep version, grounds in full colour', () => {
    expect(vivid).toHaveLength(24)
    expect(
      vivid.filter((o) => hexToOklch(o.values.light.ground)[1] < 0.12).map((o) => o.id),
    ).toEqual([])
    expect(vivid.every((o) => readable(o.values))).toBe(true)
    expect(vivid.every((o) => contrast(o.values.light.primary, o.values.light.ground) >= 3)).toBe(
      true,
    )
  })
})
