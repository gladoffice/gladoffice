// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` (docs/spec/office-hidden-data.md, Acceptance).
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { PACKAGE_LIMITS } from '../src/limits'
import * as fs from '../src/fs'
import { run, tempDir } from './helpers'

const FIXTURES = join(__dirname, '../../ooxml-repair/tests/fixtures')
const copy = (name: string) => {
  const path = join(tempDir(), name)
  copyFileSync(join(FIXTURES, name), path)
  return path
}
const ids = async (path: string) =>
  (await run(['inspect', path, '--json'])).json().detail.categories.map((c: { id: string }) => c.id)

describe('gladoffice inspect and clean', () => {
  it('inspect reports the categories as JSON', async () => {
    const path = copy('hidden-data.xlsx')
    const r = await run(['inspect', path, '--json'])
    expect(r.code).toBe(0)
    const { categories } = r.json().detail
    expect(categories.map((c: { id: string }) => c.id)).toEqual([
      'properties',
      'comments',
      'hidden-sheets',
      'hidden-rows-columns',
      'custom-xml',
      'picture-metadata',
      'external-links',
    ])
    expect(categories[0]).toMatchObject({ id: 'properties', default: true })
    expect(categories[2]).toMatchObject({ count: 2, items: ['Hidden', 'Deep'], default: false })
    const human = await run(['inspect', path])
    expect(human.stdout).toContain('hidden-sheets (2)')
  })

  it.each([
    ['hidden-data.docx', 'docs', ['revisions', 'comments', 'hidden-text']],
    ['hidden-data.xlsx', 'sheet', ['hidden-sheets', 'comments']],
    ['hidden-data.pptx', 'slides', ['hidden-slides', 'notes']],
  ])(
    'clean writes a file without the chosen categories that reopens (%s)',
    async (name, domain, remove) => {
      const path = copy(name)
      const out = join(tempDir(), `clean-${name}`)
      const before = await ids(path)
      const r = await run([
        'clean',
        path,
        '--remove',
        [...remove, 'defaults'].join(','),
        '--out',
        out,
        '--json',
      ])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      expect(r.json().detail.removed).toEqual(
        before.filter((c: string) =>
          [...remove, 'properties', 'personal-info', 'picture-metadata'].includes(c),
        ),
      )
      const after = await ids(out)
      for (const c of [...remove, 'properties', 'picture-metadata']) expect(after).not.toContain(c)
      expect(after.length).toBeGreaterThan(0)
      // the source is untouched; the result reopens in the engines
      expect(await ids(path)).toEqual(before)
      const read = await run([domain, 'read', out, '--json'])
      expect(read.code, read.stdout + read.stderr).toBe(0)
    },
    60000,
  )

  it('clean edits in place and reports what was not there', async () => {
    const path = copy('hidden-data.docx')
    const r = await run(['clean', path, '--remove', 'macros,comments', '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ removed: ['comments'], not_found: ['macros'] })
    expect(await ids(path)).not.toContain('comments')
    const docm = copy('hidden-data.docm')
    await run(['clean', docm, '--remove', 'all'])
    expect(await ids(docm)).toEqual([])
    expect(readFileSync(docm).length).toBeGreaterThan(0)
  })

  it('clean refuses an unknown category', async () => {
    const path = copy('hidden-data.pptx')
    const before = readFileSync(path)
    const r = await run(['clean', path, '--remove', 'comments,secrets', '--json'])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ code: 'invalid_argument' })
    expect(JSON.stringify(r.json())).toContain('hidden-slides')
    expect(readFileSync(path).equals(before)).toBe(true)
    expect((await run(['clean', path, '--json'])).code).toBe(1)
  })
})

it('inspects the checked snapshot without rereading the path', async () => {
  const path = copy('hidden-data.xlsx')
  const read = vi.spyOn(fs, 'readInput')
  try {
    expect(await ids(path)).toContain('hidden-sheets')
    expect(read.mock.calls.filter(([name]) => name === path)).toHaveLength(1)
  } finally {
    read.mockRestore()
  }
})

it('enforces the workbook budget on the snapshot passed to inspect', async () => {
  const path = copy('hidden-data.xlsx')
  const limit = PACKAGE_LIMITS.xlsx.maxTotalBytes
  const readInput = fs.readInput
  const read = vi.spyOn(fs, 'readInput').mockImplementation((name) => {
    const bytes = readInput(name)
    // Only the in-memory check sees this budget.
    PACKAGE_LIMITS.xlsx.maxTotalBytes = 1
    return bytes
  })
  try {
    expect((await run(['inspect', path, '--json'])).json().code).toBe('resource_limit')
  } finally {
    PACKAGE_LIMITS.xlsx.maxTotalBytes = limit
    read.mockRestore()
  }
})

it('checks the Office family of the inspection snapshot', async () => {
  const path = copy('hidden-data.xlsx')
  const read = vi
    .spyOn(fs, 'readInput')
    .mockReturnValue(readFileSync(join(FIXTURES, 'hidden-data.pptx')))
  try {
    expect((await run(['inspect', path, '--json'])).json()).toMatchObject({
      code: 'invalid_file',
      detail: { found: 'pptx', expected: 'xlsx' },
    })
  } finally {
    read.mockRestore()
  }
})
