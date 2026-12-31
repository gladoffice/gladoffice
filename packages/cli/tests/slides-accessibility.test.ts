// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part D: `slides check` of a .pptx and `design check` of a
// presentation list what the Slides editor's Check accessibility finds.
import { copyFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

interface Issue {
  code: string
  accessibility?: true
  path: string
  ids?: string[]
  suggest?: Record<string, unknown>
}
const fixture = (name: string) => resolve(import.meta.dirname, '../../../fixtures/slides', name)

async function detail(...args: string[]) {
  const res = await run([...args, '--json'])
  expect(res.code, res.stdout + res.stderr).toBe(0)
  return res.json().detail
}
const issuesOf = async (verb: string, file: string): Promise<Issue[]> =>
  ((await detail(verb, 'check', file)).issues as Issue[]).filter((i) => i.accessibility)

it('slides check lists what Check accessibility finds in a .pptx, with ids that slides apply takes', async () => {
  const dir = tempDir()
  const deck = join(dir, 'deck.pptx')
  const ops = join(dir, 'ops.json')
  copyFileSync(fixture('05-charts.pptx'), deck)
  const missing = async () =>
    (await issuesOf('slides', deck)).filter((i) => i.code === 'missing_alt_text')
  const before = await missing()
  expect(before.length).toBeGreaterThan(1)
  expect(before.every((i) => /^e_\w+$/.test(i.ids![0]!) && i.ids![0] !== 'e_undefined')).toBe(true)
  const target = (issue: Issue) => ({
    slide: Number(/\d+/.exec(issue.path)![0]),
    el: issue.ids![0],
  })
  const list = before.map((issue, i) => ({
    op: 'setElementAltText',
    target: target(issue),
    ...(i ? { decorative: true } : { text: 'Sales by region' }),
  }))
  writeFileSync(ops, JSON.stringify(list))
  await detail('slides', 'apply', deck, '--ops', ops)
  expect(await missing()).toEqual([])
  // a text ends the decorative mark
  writeFileSync(ops, JSON.stringify([{ ...list[1], decorative: undefined, text: '' }]))
  await detail('slides', 'apply', deck, '--ops', ops)
  expect(await missing()).toHaveLength(1)
})

it('the op it suggests for a table settles the finding', async () => {
  const dir = tempDir()
  const deck = join(dir, 'deck.pptx')
  const ops = join(dir, 'ops.json')
  copyFileSync(fixture('04-tables.pptx'), deck)
  const read = await detail('slides', 'read', deck)
  type Read = { id: string; type: string }
  const [slide, table] = (read.pages as { index: number; elements: Read[] }[]).flatMap((page) =>
    page.elements.filter((el) => el.type === 'table').map((el) => [page.index, el.id] as const),
  )[0]!
  writeFileSync(
    ops,
    JSON.stringify([
      {
        op: 'setTableStyle',
        target: { slide, el: table },
        styleId: '{5940675A-B579-460E-94D1-54222C63F5DA}',
        firstRow: false,
        bandRow: false,
      },
    ]),
  )
  await detail('slides', 'apply', deck, '--ops', ops)
  const headers = async () =>
    (await issuesOf('slides', deck)).filter(
      (i) => i.ids?.[0] === table && i.code === 'table_header',
    )
  const [finding] = await headers()
  expect(finding?.suggest).toMatchObject({ op: 'setTableStyle', firstRow: true })
  writeFileSync(ops, JSON.stringify([finding!.suggest]))
  await detail('slides', 'apply', deck, '--ops', ops)
  expect(await headers()).toEqual([])
})

it('design check marks the accessibility findings of a presentation', async () => {
  const dir = tempDir()
  const deck = join(dir, 'deck.glad')
  const ops = join(dir, 'ops.json')
  await detail('design', 'create', '--blank', '1920x1080', '--kind', 'deck', '--out', deck)
  writeFileSync(
    ops,
    JSON.stringify([
      {
        op: 'addChart',
        page: 0,
        type: 'pie',
        categories: ['A', 'B'],
        series: [{ name: 'S', values: [1, 2] }],
      },
    ]),
  )
  await detail('design', 'apply', deck, '--ops', ops)
  const found = await issuesOf('design', deck)
  expect(found.map((i) => i.code).sort()).toEqual(['missing_alt_text', 'no_slide_title'])
  const id = found.find((i) => i.code === 'missing_alt_text')!.ids![0]
  writeFileSync(ops, JSON.stringify([{ op: 'updateElement', id, set: { alt: 'A is a third' } }]))
  await detail('design', 'apply', deck, '--ops', ops)
  expect((await issuesOf('design', deck)).map((i) => i.code)).toEqual(['no_slide_title'])
})
