// SPDX-License-Identifier: Apache-2.0
// agents.md (docs/spec/architecture.md, Site metadata): every example is a schema 6 package
// that the real reader opens and the published JSON Schema accepts.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { readGlad } from '../../../packages/artboard/src/export/glad-package'
import { GLADOFFICE_MIME } from '../../../packages/artboard/src/export/formats'
import { gladSchema } from '../../../packages/artboard/src/export/glad-schema'
import { checkDesign } from '../../../packages/artboard/src/agent/validate'
import { SHAPES } from '../../../packages/artboard/src/data/shapes'
import fontManifest from '@gladoffice/fonts/hosted/manifest.json'

type Files = Record<string, string>
const text = readFileSync(resolve('public/agents.md'), 'utf8')
/** each example under "## Examples": its heading and its files, each after the line naming it */
const examples: { title: string; files: Files }[] = text
  .split('\n## Examples\n')[1]!
  .split('\n## ')[0]!
  .split('\n### ')
  .slice(1)
  .map((part) => ({
    title: part.split('\n')[0]!,
    files: Object.fromEntries(
      [...part.matchAll(/`([a-z0-9/-]+\.json)`:\n\n```json\n([\s\S]*?)```/g)].map((m) => [
        m[1]!,
        m[2]!,
      ]),
    ),
  }))

/** the package an agent zips from the files: mimetype and kind stored first */
function packageOf(files: Files): Uint8Array {
  const kind = (JSON.parse(files['document.json']!) as { kind?: string }).kind
  const zip: Zippable = { mimetype: [strToU8(GLADOFFICE_MIME), { level: 0 }] }
  if (kind) zip.kind = [strToU8(kind), { level: 0 }]
  for (const [name, body] of Object.entries(files)) zip[name] = strToU8(body)
  return zipSync(zip)
}

const json = (body: string) => JSON.parse(body) as Record<string, unknown>

describe('agents.md', () => {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
  ajv.addSchema(gladSchema('https://x/glad.json'))
  const document = ajv.getSchema('https://x/glad.json')!
  const pageFile = ajv.compile({ $ref: 'https://x/glad.json#/$defs/page' })

  it('every agents.md example opens, and each full example passes the validator', async () => {
    expect(examples.map((e) => e.title)).toHaveLength(5)
    for (const { title, files } of examples) {
      const doc = await readGlad(packageOf(files))
      const pages = json(files['document.json']!).pages as string[]
      expect(Object.keys(files).sort(), title).toEqual(
        ['document.json', ...pages.map((id) => `pages/${id}.json`)].sort(),
      )
      for (const [name, body] of Object.entries(files)) {
        const check = name === 'document.json' ? document : pageFile
        expect(check(json(body)), `${title}, ${name}: ${ajv.errorsText(check.errors)}`).toBe(true)
      }
      if (!json(files['document.json']!).kind) continue
      expect(checkDesign(doc).errors, title).toEqual([])
    }
    const kinds = examples.map((e) => json(e.files['document.json']!).kind)
    expect(kinds).toEqual(['design', 'deck', 'site', 'app', undefined])
  })

  it("agents.md groups place their children in the group's own coordinates", () => {
    type El = { x: number; y: number; width: number; height: number; children?: El[] }
    const groups: El[] = []
    const walk = (els: El[]) =>
      els.forEach((el) => (el.children ? (groups.push(el), walk(el.children)) : undefined))
    for (const { files } of examples)
      for (const [name, body] of Object.entries(files))
        if (name.startsWith('pages/')) walk((json(body) as { elements: El[] }).elements)
    expect(groups.length).toBeGreaterThan(0)
    // the canvas draws a child at the group's position plus its own: it must lie in the box
    for (const g of groups)
      for (const c of g.children!) {
        expect(c.x).toBeGreaterThanOrEqual(0)
        expect(c.y).toBeGreaterThanOrEqual(0)
        expect(c.x + c.width).toBeLessThanOrEqual(g.width)
        expect(c.y + c.height).toBeLessThanOrEqual(g.height)
      }
    expect(text).toMatch(/children[^.]*relative to the group/i)
  })

  it('the shortest agents.md file opens with the defaults it names', async () => {
    const doc = await readGlad(packageOf(examples.at(-1)!.files))
    expect(doc.pages[0]!.elements[0]).toMatchObject({
      fontFamily: 'Inter',
      fontWeight: 400,
      color: '#000000',
      lineHeight: 1.25,
      letterSpacing: 0,
      rotation: 0,
      opacity: 1,
    })
  })

  it('agents.md names only fonts, shapes, effects and transitions GladOffice has', async () => {
    const ticks = (from: string, to: string) => {
      const part = text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)))
      return [...part.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)
    }
    const families = (fontManifest as { families: Record<string, unknown> }).families
    const fonts = ticks('Safe choices:', 'A family that')
    expect(fonts.length).toBeGreaterThan(8)
    for (const font of fonts) expect(families[font], font).toBeDefined()
    const shapes = ticks('`shapeId` (', 'and more').slice(1)
    expect(shapes.length).toBeGreaterThan(5)
    const ids = new Set(SHAPES.map((shape) => shape.id))
    for (const shape of shapes) expect(ids.has(shape), shape).toBe(true)
    // an effect or a transition the reader does not know would be dropped on opening
    const effects = ticks('Entrance\neffects:', 'An effect')
    const transitions = ticks("a slide's transition: `{", '|\n')
      .slice(1)
      .filter((word) => /^[a-z-]+$/.test(word))
    expect(effects.length).toBeGreaterThan(5)
    expect(transitions.length).toBeGreaterThan(5)
    const deck = examples[1]!.files
    const body = (json(deck['pages/s2.json']!).elements as Record<string, unknown>[])[1]!
    const pages: Files = {}
    effects.forEach((effect, n) => {
      const animation = { ...(body.animation as object), effect }
      pages[`pages/e${n}.json`] = JSON.stringify({ id: `e${n}`, elements: [{ ...body, animation }] })
    })
    transitions.forEach((effect, n) => {
      const transition = { effect, duration: 500 }
      pages[`pages/t${n}.json`] = JSON.stringify({ id: `t${n}`, transition, elements: [] })
    })
    const names = Object.keys(pages).map((path) => path.slice(6, -5))
    const doc = await readGlad(
      packageOf({
        'document.json': JSON.stringify({ ...json(deck['document.json']!), pages: names }),
        ...pages,
      }),
    )
    expect(
      doc.pages.map((page) => page.elements[0]?.animation?.effect ?? page.transition?.effect),
    ).toEqual([...effects, ...transitions])
  })
})
