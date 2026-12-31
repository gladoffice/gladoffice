// SPDX-License-Identifier: Apache-2.0
// Convert to outlines (docs/spec/editors/design-formatting.md)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { estimateLayouter } from '../agent/critic-layouter'
import type { EmbeddedFont } from '../fonts/embed'
import { fileShapes } from '../fonts/file-shapes'
import { outliner } from '../fonts/glyph-outlines'
import type { ElementAnimation, GroupElement, ShapeElement, TextElement } from '../types'
import { createText } from '../utils/factory'
import { keepsText } from './keeps-text'

const HOSTED = join(import.meta.dirname, '../../../fonts/hosted')
const facesOf = (slug: string, family: string): EmbeddedFont[] => {
  const { faces, ranges } = JSON.parse(readFileSync(join(HOSTED, slug, 'faces.json'), 'utf8')) as {
    faces: { file: string; weight: [number, number]; italic?: boolean; r?: number }[]
    ranges: string[]
  }
  return faces.map((f) => ({
    family,
    path: f.file,
    weight: f.weight,
    ...(f.italic ? { italic: true } : {}),
    ...(f.r === undefined ? {} : { range: ranges[f.r] }),
    mime: 'font/woff2' as const,
    bytes: new Uint8Array(readFileSync(join(HOSTED, slug, f.file))),
  }))
}
const text = (over: Partial<TextElement> = {}) =>
  createText({
    id: 't',
    x: 100,
    y: 50,
    width: 400,
    height: 100,
    fontSize: 80,
    text: 'Hill',
    ...over,
  })
const shapes = (el: TextElement) => fileShapes(facesOf('inter', 'Inter'), estimateLayouter)(el)

it('a text becomes one shape where its letters were', async () => {
  const made = (await shapes(text({ color: '#ff0000', name: 'Title' }))) as ShapeElement
  expect(made).toMatchObject({ type: 'shape', id: 't', name: 'Title', fill: '#ff0000' })
  expect(made.path).toMatch(/^M[\d.]+ [\d.]+/)
  // a capital of Inter is 0.73 em high and its first letter starts at the box's left edge
  expect(made.height / 80).toBeGreaterThan(0.7)
  expect(made.height / 80).toBeLessThan(0.8)
  expect(made.x - 100).toBeGreaterThan(0)
  expect(made.x - 100).toBeLessThan(15)
  // the line is 100 px high: the capital's middle is near its middle
  expect(Math.abs(made.y + made.height / 2 - 100)).toBeLessThan(6)
  const right = (await shapes(text({ align: 'right' }))) as ShapeElement
  expect(500 - (right.x + right.width)).toBeLessThan(15)
  const two = (await shapes(text({ text: 'Hill\nHill', height: 200 }))) as ShapeElement
  expect(two.height - made.height).toBeCloseTo(100, 0)
})

it('each colour is a shape of its own in a group', async () => {
  const made = (await shapes(
    text({
      text: 'Hill',
      paragraphs: [{ runs: [{ text: 'Hi' }, { text: 'll', color: '#00ff00' }] }],
      color: '#ff0000',
    }),
  )) as GroupElement
  expect(made).toMatchObject({ type: 'group', id: 't' })
  const [red, green] = made.children as ShapeElement[]
  expect([red!.fill, green!.fill]).toEqual(['#ff0000', '#00ff00'])
  expect(red!.x).toBe(0)
  expect(green!.x).toBeGreaterThan(red!.width)
  expect(green!.x + green!.width).toBeCloseTo(made.width, 3)
})

it('a turned text keeps its place', async () => {
  const flat = (await shapes(text())) as ShapeElement
  const turned = (await shapes(text({ rotation: 180 }))) as ShapeElement
  // turned about the box's middle, 300 / 100: the ink is on the other side of it
  expect(turned.rotation).toBe(180)
  expect(turned.x + turned.width / 2).toBeCloseTo(600 - (flat.x + flat.width / 2), 3)
  expect(turned.y + turned.height / 2).toBeCloseTo(200 - (flat.y + flat.height / 2), 3)
})

it('a right-to-left line begins at its right', async () => {
  const outline = await outliner(facesOf('heebo', 'Heebo'))
  const style = { family: 'Heebo', weight: 400, size: 80, spacing: 0 }
  const both = await outline('אב גד', style)
  const first = await outline('אב', style)
  if ('missing' in both || 'missing' in first) throw new Error('no outlines')
  const xs = (commands: typeof both.commands) =>
    commands.flatMap(({ args }) => args.filter((_, k) => k % 2 === 0))
  const move = both.width - first.width
  const right = xs(both.commands).slice(-xs(first.commands).length)
  xs(first.commands).forEach((x, i) => expect(right[i]).toBeCloseTo(x + move, 1))

  // the same where the words are runs of their own
  const made = (await fileShapes(
    facesOf('heebo', 'Heebo'),
    estimateLayouter,
  )(
    text({
      text: 'אב גד',
      fontFamily: 'Heebo',
      color: '#ff0000',
      paragraphs: [{ runs: [{ text: 'אב ' }, { text: 'גד', color: '#00ff00' }] }],
    }),
  )) as GroupElement
  const [red, green] = made.children as ShapeElement[]
  expect([red!.fill, green!.fill].sort()).toEqual(['#00ff00', '#ff0000'])
  const at = (fill: string) => (red!.fill === fill ? red! : green!).x
  expect(at('#ff0000')).toBeGreaterThan(at('#00ff00'))
})

it('the role and the other widths stay', async () => {
  const made = (await shapes(
    text({ role: 'title', responsive: { phone: { x: 10, y: 20, fontSize: 40, align: 'left' } } }),
  )) as ShapeElement
  expect(made.role).toBe('title')
  const { phone } = made.responsive!
  expect(phone!.width).toBeCloseTo(made.width / 2, 3)
  expect(phone!.x).toBeCloseTo(10 + (made.x - 100) / 2, 3)
  expect(phone).not.toHaveProperty('align')
})

it('letter effects go and the others stay', async () => {
  const step = (effect: string, over = {}): ElementAnimation =>
    ({ effect, duration: 500, delay: 0, trigger: 'auto', order: 0, ...over }) as ElementAnimation
  const made = (await shapes(
    text({
      animation: step('typewriter'),
      animations: [step('fade'), step('rise', { byParagraph: true })],
    }),
  )) as ShapeElement
  expect(made.animation?.effect).toBe('fade')
  expect(made.animations).toBeUndefined()
})

it('what cannot be outlined says why', async () => {
  expect(keepsText(text())).toBeNull()
  for (const over of [
    { text: ' ' },
    { warp: { preset: 'textArchUp' } },
    { align: 'justify' as const },
    { underline: true },
    { text: 'שלום Hill' },
    { field: 'date' as const },
  ])
    expect(keepsText(text(over)), JSON.stringify(over)).toBeTruthy()
  expect(await shapes(text({ fontFamily: 'No Such Font' }))).toHaveProperty('missing')
  expect(await shapes(text({ listStyle: 'bullet' }))).toHaveProperty('why')
})
