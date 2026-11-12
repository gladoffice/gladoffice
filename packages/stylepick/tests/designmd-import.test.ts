// SPDX-License-Identifier: Apache-2.0
// Importing a DESIGN.md into a document with the real engine (docs/spec/stylepick.md 8.1);
// the editor's part is packages/artboard/src/restyle/designmd.test.ts.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/model'
import { expect, it } from 'vitest'
import { importDesignMd } from '../src/designmd/import'
import { applyItems } from '../src/engine/items'
import type { LineValues } from '../src/items/types'
import { readJson } from '../tools/lib/data'

const DIR = join(import.meta.dirname, '..', '..', 'templates', 'templates')
const FILE =
  readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .find((f) => /^(deck|slides|presentation)/.test(f)) ??
  readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()[0]!
const template = (): ArtboardDocument => {
  const t = JSON.parse(readFileSync(join(DIR, FILE), 'utf8'))
  return {
    schema: 3,
    id: FILE,
    name: t.name,
    width: t.width,
    height: t.height,
    pages: t.pages,
    ...(t.masters ? { masters: t.masters } : {}),
    kind: t.kind,
    createdAt: 0,
    updatedAt: 0,
  } as ArtboardDocument
}
const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])
const texts = (doc: ArtboardDocument) =>
  doc.pages.flatMap((p) => flat(p.elements)).filter((el) => el.type === 'text' && el.role)

const MD = [
  '# Acme — design system',
  '```css',
  ':root { --color-bg: #FFFFFF; --color-text: #10203A; --color-primary: #E4572E; --color-secondary: #17BEBB;',
  "  --font-heading: 'Sora', sans-serif; --font-body: 'Unserved Grotesk', sans-serif; --radius-md: 12px; }",
  '```',
].join('\n')
const has = (f: string) => (f.toLowerCase() === 'sora' ? 'Sora' : undefined)

it('importDesignMd writes colours, fonts and corners and records them with their values', () => {
  const doc = template()
  const { doc: out, report } = importDesignMd(doc, MD, { has })
  expect(report.name).toBe('Acme')
  expect(report.applied).toEqual(['colours', 'fonts', 'corners'])
  expect(report.missing.map((m) => m.family)).toEqual(['Unserved Grotesk'])
  const design = out.design!
  for (const item of ['colour', 'fonts', 'shapes'] as const) {
    expect(design.items[item]).toMatch(/^designmd:/)
    expect(design.imported?.[item]?.id).toBe(design.items[item])
  }
  const fonts = design.imported!.fonts!.values as { heading: { family: string } }
  expect(fonts.heading.family).toBe('Sora')
  // the texts take the option's faces (this template's text is in a script with its own faces)
  const family = (d: ArtboardDocument) =>
    texts(d).map((t) => (t as { fontFamily?: string }).fontFamily)
  expect(family(out)).not.toEqual(family(doc))
  // the input is never changed
  expect(doc.design).toBeUndefined()
})

it('hand-set properties stay', () => {
  const doc = template()
  const text = texts(doc)[0]! as CanvasElement & { color: string; custom?: string[] }
  text.color = '#ABCDEF'
  text.custom = ['color']
  const { doc: out } = importDesignMd(doc, MD, { has })
  const after = texts(out).find((t) => t.id === text.id) as { color: string }
  expect(after.color).toBe('#ABCDEF')
})

it('the imported options survive a later item change', () => {
  const { doc: imported } = importDesignMd(template(), MD, { has })
  // the record travels as JSON, as in a .glad file
  const loaded = JSON.parse(JSON.stringify(imported)) as ArtboardDocument
  const lines = readJson<{ id: string; values: LineValues }[]>('data/items/lines.json')[0]!
  const { doc: later } = applyItems(loaded, { lines })
  expect(later.design!.items.lines).toBe(lines.id)
  expect(later.design!.imported).toEqual(loaded.design!.imported)
  // a later colour choice drops the imported colour, keeps the fonts and shapes
  const colour = readJson<{ id: string; values: never }[]>('data/items/colour.json')[0]!
  const { doc: recoloured } = applyItems(later, { colour })
  expect(recoloured.design!.imported?.colour).toBeUndefined()
  expect(recoloured.design!.imported?.fonts).toEqual(loaded.design!.imported!.fonts)
})
