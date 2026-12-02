// SPDX-License-Identifier: Apache-2.0
// A DESIGN.md theme as GladOffice values (docs/spec/stylepick.md 8.1, Importing a DESIGN.md).
import { expect, it } from 'vitest'
import { contrast } from '../src/core/color'
import { colourOption, docTheme, fontOption, parseDesignMd, shapeValues } from '../src/designmd'
import { COLOUR_ROLES } from '../src/items/types'

const HEX = /^#[0-9A-F]{6}$/i

it('missing roles and a missing dark side are derived', () => {
  const theme = parseDesignMd(
    ':root { --color-bg: #FFFFFF; --color-text: #1A1A1A; --color-primary: #2255CC; }',
  )
  const { values, id } = colourOption(theme)
  expect(id).toMatch(/^designmd:[0-9a-f]{8}$/)
  for (const side of ['light', 'dark'] as const)
    for (const role of COLOUR_ROLES) expect(values[side][role], `${side} ${role}`).toMatch(HEX)
  // the file's own roles stay as written
  expect(values.light.ground).toBe('#FFFFFF')
  expect(values.light.text).toBe('#1A1A1A')
  expect(values.light.primary).toBe('#2255CC')
  // the dark side is a dark ground with readable text
  expect(contrast(values.dark.ground, '#000000')).toBeLessThan(
    contrast(values.dark.ground, '#FFFFFF'),
  )
  expect(contrast(values.dark.text, values.dark.ground)).toBeGreaterThanOrEqual(4.5)
  // the same values give the same option
  expect(colourOption(theme).id).toBe(id)
})

it('text that fails contrast is moved to 4.5:1', () => {
  const theme = parseDesignMd(
    ':root { --color-bg: #FFFFFF; --color-text: #BBBBBB; --color-primary: #2255CC; }',
  )
  const option = colourOption(theme)
  expect(option.contrastFixed).toBe(true)
  expect(contrast(option.values.light.text, '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
  const fine = colourOption(parseDesignMd(':root { --color-bg: #FFFFFF; --color-text: #222222; }'))
  expect(fine.contrastFixed).toBe(false)
})

it('a font we do not serve keeps the current one and is named', () => {
  const served = new Map(
    ['Inter', 'Source Serif 4'].map((f) => [f.toLowerCase().replace(/\s+/g, ''), f]),
  )
  const has = (f: string) => served.get(f.toLowerCase().replace(/\s+/g, ''))
  const theme = parseDesignMd(
    ':root { --color-bg: #fff; --font-heading: "Acme Display", serif; --font-body: inter, sans-serif; }',
  )
  const { option, missing } = fontOption(theme, has, { heading: 'Source Serif 4', body: 'Lora' })
  expect(missing).toEqual([{ family: 'Acme Display', kept: 'Source Serif 4' }])
  expect(option?.values.heading.family).toBe('Source Serif 4')
  expect(option?.values.body.family).toBe('Inter')
  expect(option?.values.scripts['zh-Hans'].body.family).toBeTruthy()
  // nothing served: no fonts option at all
  const none = fontOption(parseDesignMd(':root { --color-bg: #fff; --font-body: Nope; }'), has, {
    body: 'Lora',
    heading: 'Lora',
  })
  expect(none.option).toBeUndefined()
  expect(none.missing).toEqual([{ family: 'Nope', kept: 'Lora' }])
})

it('corners, border and shadows lie over the current shapes', () => {
  const theme = parseDesignMd(
    ':root { --color-bg: #fff; --radius-md: 8px; --border: 2px solid #ccc; --shadow-1: none; }',
  )
  const shapes = shapeValues(theme, {
    radius: 0,
    mask: 'circle',
    shadow: { x: 0, y: 4, blur: 8, role: 'text', alpha: 0.2 },
  })!
  expect(shapes.radius).toBeCloseTo(8 / 160)
  expect(shapes.mask).toBe('circle')
  expect(shapes.outline).toEqual({ role: 'line', width: 2 })
  expect(shapes.shadow).toBeUndefined()
  expect(shapeValues(parseDesignMd(':root { --color-bg: #fff; }'))).toBeUndefined()
})

it("a GladOffice DESIGN.md's own corners per kind come back as radii", () => {
  // Bauhaus exported: medium corners 20 px, square cards, pill buttons
  const theme = parseDesignMd(
    ':root { --color-bg: #fff; --radius-sm: 10px; --radius-md: 20px; --radius-lg: 30px; --radius-full: 9999px; --radius-card: 0px; --radius-button: 9999px; }',
  )
  expect(theme.radius).toEqual({ sm: 10, md: 20, lg: 30 })
  expect(theme.radii).toEqual({ card: 0, button: 9999 })
  const shapes = shapeValues(theme, { radius: 0, mask: 'none', radii: { badge: 0 } })!
  expect(shapes.radius).toBeCloseTo(20 / 160)
  expect(shapes.radii).toEqual({ badge: 0, card: 0, button: 0.5 })
})

it('a document theme has ten colours and two fonts', () => {
  const theme = parseDesignMd(
    ':root { --color-bg: #FFFFFF; --color-surface: #F2F2F2; --color-text: #111111; --color-text-muted: #555555; --color-primary: #2255CC; --color-secondary: #CC2255; --color-accent: #22AA55; --text-h1: 40px; --text-body: 16px; }',
  )
  const doc = docTheme(theme, { major: 'Inter', minor: 'Lora' })
  expect(Object.keys(doc.colors)).toHaveLength(10)
  for (const v of Object.values(doc.colors)) expect(v).toMatch(/^[0-9A-F]{6}$/)
  expect(doc.colors).toMatchObject({
    dk1: '111111',
    lt1: 'FFFFFF',
    dk2: '555555',
    lt2: 'F2F2F2',
    accent1: '2255CC',
    accent2: 'CC2255',
    accent3: '22AA55',
  })
  expect(doc.fonts).toEqual({ major: 'Inter', minor: 'Lora' })
  expect(doc.sizes).toEqual({ h1: 30, body: 12 })
})
