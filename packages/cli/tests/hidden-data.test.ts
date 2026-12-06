// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` (docs/spec/office-hidden-data.md, Acceptance).
import { copyFileSync, readFileSync, renameSync, writeFileSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { PACKAGE_LIMITS } from '../src/limits'
import { readCentralDirectory } from '@gladoffice/zip-gate'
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

  it('clean refuses a --remove list that names no category', async () => {
    const path = copy('hidden-data.pptx')
    const before = readFileSync(path)
    for (const remove of [',', ' , ']) {
      const r = await run(['clean', path, '--remove', remove, '--json'])
      expect(r.json(), remove).toMatchObject({ code: 'invalid_argument' })
    }
    expect(readFileSync(path).equals(before)).toBe(true)
  })
})

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, openSync: vi.fn(fs.openSync), readSync: vi.fn(fs.readSync) }
})

it('inspects the workbook through one open handle and one payload pass', async () => {
  const path = copy('hidden-data.xlsx')
  const original = readFileSync(path)
  const entries = readCentralDirectory(original).filter((entry) => !entry.directory)
  const real = await vi.importActual<typeof import('node:fs')>('node:fs')
  let opens = 0
  let fd = -1
  const swap = vi.mocked(openSync).mockImplementation((name, flags, mode) => {
    const handle = real.openSync(name, flags, mode)
    if (name === path && ++opens === 1) {
      fd = handle
      renameSync(path, path + '.old')
      writeFileSync(path, 'replacement')
    }
    return handle
  })
  vi.mocked(readSync).mockClear()
  try {
    expect(await ids(path)).toContain('hidden-sheets')
    expect(opens).toBe(1)
    const reads: readonly unknown[][] = vi.mocked(readSync).mock.calls
    for (const entry of entries.filter((e) => e.csize > 0)) {
      const starts = reads.filter(([file, , , , at]) => file === fd && at === entry.dataStart)
      expect(starts, entry.name).toHaveLength(1)
    }
  } finally {
    swap.mockImplementation(real.openSync)
  }
})

it('enforces the workbook budget on the input passed to inspect', async () => {
  const path = copy('hidden-data.xlsx')
  const limit = PACKAGE_LIMITS.xlsx.maxTotalBytes
  PACKAGE_LIMITS.xlsx.maxTotalBytes = 1
  try {
    expect((await run(['inspect', path, '--json'])).json().code).toBe('resource_limit')
  } finally {
    PACKAGE_LIMITS.xlsx.maxTotalBytes = limit
  }
})

it('checks the Office family of the inspection input', async () => {
  const path = copy('hidden-data.xlsx')
  copyFileSync(join(FIXTURES, 'hidden-data.pptx'), path)
  expect((await run(['inspect', path, '--json'])).json()).toMatchObject({
    code: 'invalid_file',
    detail: { found: 'pptx', expected: 'xlsx' },
  })
})

it('clean inspects and writes one workbook snapshot', async () => {
  const path = copy('hidden-data.xlsx')
  const out = join(tempDir(), 'clean.xlsx')
  const earlier = await run(['clean', path, '--remove', 'hidden-sheets', '--json'])
  expect(earlier.code).toBe(0)
  const before = readFileSync(path)
  const last = readCentralDirectory(before)
    .filter((entry) => !entry.directory)
    .at(-1)!
  const real = await vi.importActual<typeof import('node:fs')>('node:fs')
  let updated = false
  let inputFd = -1
  let reads = 0
  const opened = vi.mocked(openSync).mockImplementation((name, flags, mode) => {
    const fd = real.openSync(name, flags, mode)
    if (name === path) inputFd = fd
    return fd
  })
  const read = vi.mocked(readSync).mockImplementation((...args: Parameters<typeof readSync>) => {
    const n = real.readSync(...args)
    const [, , , length, offset] = args as unknown as [number, Buffer, number, number, number]
    if (args[0] !== inputFd) return n
    if (
      !updated &&
      ((++reads === 1 && offset === 0 && n === before.length) ||
        (offset >= last.dataStart && offset + length === last.dataStart + last.csize))
    ) {
      updated = true
      copyFileSync(join(FIXTURES, 'hidden-data.xlsx'), path)
    }
    return n
  })
  try {
    const r = await run(['clean', path, '--out', out, '--remove', 'hidden-sheets', '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(updated).toBe(true)
    expect(r.json().detail).toMatchObject({ not_found: ['hidden-sheets'] })
    expect(await ids(path)).toContain('hidden-sheets')
    expect(await ids(out)).not.toContain('hidden-sheets')
  } finally {
    opened.mockImplementation(real.openSync)
    read.mockImplementation(real.readSync)
  }
})
