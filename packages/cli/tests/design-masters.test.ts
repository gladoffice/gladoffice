// SPDX-License-Identifier: Apache-2.0
// A deck's slide master and layouts from the CLI (docs/spec/agent-editors.md, Slide masters and layouts).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

interface MasterRow {
  index: number
  id: string
  kind: string
  name: string
  layout?: string
  slides?: number[]
  elements: { id: string; placeholder?: string }[]
}

describe('design masters', () => {
  it("design read --masters and design apply master ops edit a deck's masters", async () => {
    const dir = tempDir()
    const file = join(dir, 'deck.glad')
    const created = await run([
      'design',
      'create',
      '--blank',
      '1920x1080',
      '--kind',
      'deck',
      '--out',
      file,
      '--json',
    ])
    expect(created.code, created.stdout).toBe(0)
    const readMasters = async () => {
      const r = await run(['design', 'read', file, '--masters', '--json'])
      expect(r.code, r.stdout).toBe(0)
      return r.json().detail.masters as MasterRow[]
    }
    const before = await readMasters()
    expect(before[0]!.kind).toBe('master')
    // the plain outline names each page's placeholders and a layout's slides
    const plain = await run(['design', 'read', file, '--masters'])
    expect(plain.stdout).toMatch(/placeholders: title/)
    expect(plain.stdout).toMatch(/slides: 0/)
    const title = before[0]!.elements.find((e) => e.placeholder === 'title')!
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'editMasters',
          ops: [
            {
              op: 'addElement',
              page: 0,
              element: { type: 'shape', id: 'logo', x: 1760, y: 40, width: 120, height: 120 },
            },
            { op: 'updateElement', id: title.id, set: { fontFamily: 'Lora' } },
          ],
        },
        { op: 'addLayout', name: 'Quote', placeholders: ['title', 'body'] },
      ]),
    )
    const applied = await run(['design', 'apply', file, '--ops', ops, '--json'])
    expect(applied.code, applied.stdout).toBe(0)
    const after = await readMasters()
    expect(after[0]!.elements.some((e) => e.id === 'logo')).toBe(true)
    expect(after.find((m) => m.layout === 'custom-1')).toMatchObject({ name: 'Quote', slides: [] })
    // the slide shows the logo as its master copy
    const deck = await run(['design', 'read', file, '--json'])
    const slide = deck.json().detail.pages[0] as { elements: { x: number; locked?: boolean }[] }
    expect(slide.elements.some((e) => e.x === 1760 && e.locked)).toBe(true)
    // a design that is not a deck has none
    const poster = join(dir, 'poster.glad')
    await run(['design', 'create', '--blank', '1080x1080', '--out', poster, '--json'])
    const refused = await run(['design', 'read', poster, '--masters', '--json'])
    expect(refused.code).not.toBe(0)
    // seven CLI runs, each its own process
  }, 240_000)
})
