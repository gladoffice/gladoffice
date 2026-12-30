// SPDX-License-Identifier: Apache-2.0
// What `slides apply` answers about a batch (docs/spec/agent-editors.md, MCP coverage › Op
// batches): the ids it creates, and every rejected op at once.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OP_DOCS } from '@gladoffice/pptx-ops/op-docs'
import { slidesFieldError, slidesOpFields } from '../src/formats/pptx-fields'
import { INCH, REPO, applyOk, applyOps, businessDeck, readDeck } from './slides-ops-helpers'

const T = 60_000
const box = { x: INCH, y: INCH, cx: 2 * INCH, cy: INCH }

describe('slides apply batches', () => {
  it(
    'created ids are the durable ids slides read shows, and later batches target them',
    async () => {
      const { file } = businessDeck()
      const detail = await applyOk(file, [
        {
          op: 'addChart',
          target: { slide: 4 },
          kind: 'bar',
          categories: ['Q1', 'Q2'],
          series: [{ name: 'Installs', values: [40, 85] }],
          offset: box,
        },
        { op: 'addElement', target: { slide: 4 }, kind: 'rect', offset: box },
        { op: 'addConnector', target: { slide: 2 }, from: 'e_3', to: 'e_4' },
        { op: 'addTable', target: { slide: 4 }, rows: 2, cols: 2, offset: box },
      ])
      const created = detail.records.map((r: { created: string[] }) => r.created[0])
      const deck = await readDeck(file)
      const ids = (slide: number) => deck.pages[slide].elements.map((e: { id: string }) => e.id)
      for (const id of created) expect(id).toMatch(/^e_[0-9a-f]+$/)
      expect(ids(4)).toEqual(expect.arrayContaining([created[0], created[1], created[3]]))
      expect(ids(2)).toContain(created[2])
      await applyOk(file, [
        { op: 'setFill', target: { slide: 4, el: created[1] }, fill: '#1A73E8' },
        {
          op: 'setChart',
          target: { slide: 4, el: created[0] },
          patch: { title: 'Installs per quarter' },
        },
      ])
    },
    T,
  )

  it(
    'slides ops refuse unknown fields with a did you mean, and addChart points chart options at setChart',
    async () => {
      const { file } = businessDeck()
      const before = readFileSync(file)
      const r = await applyOps(file, [
        {
          op: 'addChart',
          target: { slide: 4 },
          kind: 'bar',
          categories: ['Q1'],
          series: [{ name: 'x', values: [1] }],
          offset: box,
          // addChart takes legend, gridlines and fontSize itself; the axis titles only setChart's
          // patch sets
          legend: 'none',
          gridlines: true,
          catAxisTitle: 'Quarter',
          fontSise: 18,
        },
        { op: 'setTransition', target: { slide: 1 }, kind: 'push', durationMs: 600 },
        {
          op: 'addChart',
          target: { slide: 4 },
          kind: 'bar',
          categories: ['Q1'],
          series: [{ name: 'x', values: [1] }],
          offset: box,
          colorSheme: ['#112233'],
        },
      ])
      expect(r.code).toBe(1)
      const [chart, transition, misspelt] = r.json.detail.failures
      expect(chart.index).toBe(0)
      expect(chart.message).toContain(
        '"catAxisTitle" (set it after adding with setChart patch.catAxisTitle)',
      )
      expect(chart.message).toContain('"fontSise" (did you mean "fontSize"?)')
      expect(chart.message).not.toMatch(/"(?:legend|gridlines)"/)
      expect(transition).toMatchObject({ index: 1 })
      expect(transition.message).toMatch(/unknown field "durationMs"/)
      expect(misspelt.message).toContain('"colorSheme" (did you mean "colorScheme"?)')
      expect(readFileSync(file).equals(before)).toBe(true)
    },
    T,
  )

  it(
    'a setChart patch with an unknown field is refused with the closest patch field, and its group is known',
    async () => {
      const { file } = businessDeck()
      const inGroup = { target: { slide: 4, el: 'e_2' }, group: 'e_1', patch: { title: 'T' } }
      const grouped = await applyOps(file, [{ op: 'setChart', ...inGroup }])
      expect(grouped.json.detail.failures[0].message).not.toContain('unknown field')
      const r = await applyOps(file, [
        { op: 'setChart', target: { slide: 4, el: 'e_2' }, patch: { legnd: 'none' } },
      ])
      expect(r.code).toBe(1)
      expect(r.json.detail.failures[0].message).toContain('"legnd" (did you mean "legend"?)')
    },
    T,
  )

  it(
    'a dry run and an atomic batch report every rejected op with its index',
    async () => {
      const { file } = businessDeck()
      const before = readFileSync(file)
      const ops = [
        { op: 'addElement', target: { slide: 4 }, kind: 'rect', offset: box },
        { op: 'setFill', target: { slide: 4, el: 'e_nope' }, fill: '#1A73E8' },
        { op: 'setNotes', target: { slide: 0 }, text: 'Hello' },
        { op: 'setTransition', target: { slide: 1 }, kind: 'slide' },
        { op: 'setNotes', target: { slide: 0 }, txt: 'Hello' },
      ]
      for (const extra of [['--dry-run'], []]) {
        const r = await applyOps(file, ops, extra)
        expect(r.code, r.stdout).toBe(1)
        expect(r.json.detail.failures.map((f: { index: number }) => f.index)).toEqual([1, 3, 4])
        expect(r.json.detail.batch).toMatchObject({ total: 5, applied: 0, failed: 3 })
        expect(r.json.message).toMatch(/3 ops rejected/)
      }
      expect(readFileSync(file).equals(before)).toBe(true)
    },
    T,
  )

  it('every slides op example passes the field check', async () => {
    const fields = slidesOpFields(OP_DOCS)
    for (const [name, doc] of Object.entries(OP_DOCS))
      for (const example of doc.examples) {
        const op = JSON.parse(example) as Record<string, unknown>
        expect(slidesFieldError(op, fields), `${name}: ${example}`).toBeNull()
      }
  })

  it('every field a slides op handler reads is a field the check allows', () => {
    const fields = slidesOpFields(OP_DOCS)
    // an op that every surface refuses has no fields to allow (headless-parity.test.ts checks
    // that each one listed is refused)
    const { notRun } = JSON.parse(
      readFileSync(join(import.meta.dirname, 'headless-parity.json'), 'utf8'),
    ) as { notRun: Record<string, string> }
    const dir = join(REPO, 'packages/pptx-ops/src/ops')
    const missing: string[] = []
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const source = readFileSync(join(dir, file), 'utf8')
      for (const start of source.matchAll(/\bregister\(\{\s*name: '(\w+)'/g)) {
        // the register call's own text, up to its closing brace
        let depth = 0
        let end = start.index + start[0].indexOf('{')
        for (; end < source.length; end++) {
          if (source[end] === '{') depth++
          else if (source[end] === '}' && --depth === 0) break
        }
        const body = source.slice(start.index, end)
        const name = start[1]!
        if (Object.hasOwn(notRun, `slides:${name}`)) continue
        const allowed = fields.get(name) ?? []
        for (const [, field] of body.matchAll(/\bop\.(\w+)\b/g))
          if (field !== 'op' && !allowed.includes(field!)) missing.push(`${name}.${field}`)
      }
    }
    expect([...new Set(missing)]).toEqual([])
  })

  it(
    'slides read lists layout part paths that target.part takes',
    async () => {
      const { file } = businessDeck()
      const before = await readDeck(file, ['--layouts'])
      const master = before.masters[0]
      const shape = master.elements.find((e: { type: string }) => e.type === 'shape')
      expect(before.layouts[0].path).toMatch(/^ppt\/slideLayouts\/slideLayout\d+\.xml$/)
      await applyOk(file, [
        { op: 'addLayout', copy: before.layouts[0].path, name: 'Quote' },
        { op: 'setFill', target: { part: master.path, el: shape.id }, fill: '#1A73E8' },
      ])
      await applyOk(file, [{ op: 'renameLayout', layout: 'Quote', name: 'Agenda' }])
      const after = await readDeck(file, ['--layouts'])
      expect(after.layouts.map((l: { name: string }) => l.name)).toContain('Agenda')
      expect(after.layouts).toHaveLength(before.layouts.length + 1)
    },
    T,
  )
})
