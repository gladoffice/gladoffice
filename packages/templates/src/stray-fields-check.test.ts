// SPDX-License-Identifier: MIT
// A template's pages hold only the fields the reader keeps (docs/spec/editors/design.md, The
// .glad file, Strict fields): the template validator names a field the reader would refuse.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Template } from '@gladoffice/artboard/types'
import { droppedValueCheck, strayFieldCheck } from '../tools/stray-fields-check'

const FILTERS = { brightness: 100, contrast: 100, saturate: 100, blur: 0, grayscale: 0, sepia: 0 }
const box = { x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1 }

const picture = {
  id: 'pic',
  type: 'image',
  ...box,
  src: 'asset:a.webp',
  filters: FILTERS,
  naturalAspect: 1,
  flipH: false,
  flipV: false,
  borderColor: '#ffffff',
  borderWidth: 6,
}
const shape = { id: 'ground', type: 'shape', ...box, shapeId: 'rect', fill: '#222222' }
const stage = (extra: Record<string, unknown> = {}) => ({
  id: 'stage',
  type: 'group',
  ...box,
  children: [shape, picture],
  ...extra,
})
const template = (elements: unknown[]) =>
  ({
    id: 'website-x-g1',
    category: 'website',
    pages: [{ id: 'p', name: 'Home', elements }],
  }) as unknown as Template

describe('stray fields in a template', () => {
  it("a group carrying a picture's fields is named with its path", () => {
    const t = template([
      {
        id: 'band',
        type: 'group',
        ...box,
        children: [
          stage({ filters: FILTERS, naturalAspect: 1, flipH: false, borderColor: '#ffffff' }),
        ],
      },
    ])
    expect(strayFieldCheck(t)).toEqual([
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].filters; another tool's data belongs in "extensions"`,
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].naturalAspect; another tool's data belongs in "extensions"`,
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].flipH; another tool's data belongs in "extensions"`,
      `website-x-g1.json: unknown field pages[0].elements[0].children[0].borderColor; another tool's data belongs in "extensions"`,
    ])
  })

  it('a template whose pages the reader keeps whole has no problem', () => {
    // the picture keeps its own fields; the group holds only group fields
    expect(strayFieldCheck(template([stage()]))).toEqual([])
    // the template's own fields are not the pages' (the reader never sees them)
    const t = template([stage()])
    Object.assign(t, { importance: 40, tags: ['a'], created: '2026-11-28T10:00:00Z' })
    expect(strayFieldCheck(t)).toEqual([])
  })

  it('the tool reads the folder TEMPLATES_DIR names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stray-fields-'))
    try {
      const t = template([{ ...shape, fx: 3 }])
      writeFileSync(join(dir, 'website-x-g1.json'), JSON.stringify(t))
      const tool = fileURLToPath(new URL('../tools/stray-fields-check.ts', import.meta.url))
      const env = { ...process.env, TEMPLATES_DIR: dir }
      const { status, stdout } = spawnSync('bun', [tool], { env, encoding: 'utf8' })
      expect(stdout).toContain('website-x-g1.json: unknown field pages[0].elements[0].fx;')
      expect(status).toBe(1)
    } finally {
      rmSync(dir, { recursive: true })
    }
  })

  it('a long list is cut after five paths and counted', () => {
    const t = template([
      stage({
        filters: FILTERS,
        naturalAspect: 1,
        flipH: false,
        flipV: false,
        borderColor: '#fff',
        borderWidth: 6,
        shadow: { x: 0, y: 0, blur: 1, color: '#000' },
      }),
    ])
    const lines = strayFieldCheck(t)
    expect(lines).toHaveLength(6)
    expect(lines[5]).toBe('website-x-g1.json: and 2 more unknown fields')
  })
})

describe('values the reader drops from a template', () => {
  const sized = (elements: unknown[]) =>
    ({ ...template(elements), name: 'X', width: 1440, height: 900 }) as unknown as Template

  it('a value the format does not have is named with its path', () => {
    const icon = { ...shape, id: 'icon', path: 'M50 20 L50 87 CNaN NaN NaN', strokeCap: 'butt' }
    const text = { responsive: { tablet: { layout: { width: 'fill', margin: { l: 16 } } } } }
    expect(
      droppedValueCheck(
        sized([
          { ...shape, ...text },
          stage({ children: [{ ...shape, fillRule: 'nonzero' }, icon] }),
        ]),
      ),
    ).toEqual([
      'website-x-g1.json: pages[0].elements[0].responsive.tablet.layout.margin: {"l":16} was dropped by the reader',
      'website-x-g1.json: pages[0].elements[1].children[0].fillRule: "nonzero" was dropped by the reader',
      'website-x-g1.json: pages[0].elements[1].children[1].path: "M50 20 L50 87 CNaN NaN NaN" was dropped by the reader',
      'website-x-g1.json: pages[0].elements[1].children[1].strokeCap: "butt" was dropped by the reader',
    ])
  })

  it('a run that says what its text says is no dropped value', () => {
    const text = {
      id: 't',
      type: 'text',
      ...box,
      text: '9:41',
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 600,
      color: '#111111',
      align: 'left',
      paragraphs: [{ runs: [{ text: '9:41', fontWeight: 600 }], align: 'left' }],
    }
    expect(droppedValueCheck(sized([text]))).toEqual([])
  })

  it('library pictures and models are no dropped values', () => {
    const t = sized([{ ...shape, fillImage: { src: 'asset:a.webp', mode: 'fill' } }, stage()])
    Object.assign(t.pages[0]!, {
      backgroundImage: { src: 'asset:b.webp', mode: 'fill' },
      flyThrough: {
        kind: 'model',
        src: 'model:kenney-space-rover',
        bounds: { center: [0, 0, 0], radius: 1 },
        stops: {},
      },
    })
    expect(droppedValueCheck(t)).toEqual([])
  })
})
