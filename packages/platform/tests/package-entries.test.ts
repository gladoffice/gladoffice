// SPDX-License-Identifier: Apache-2.0
// What each package's reader reads: one copy for the checkers (docs/spec/gladdoc.md,
// Ownership).
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import {
  checkedFormat,
  FOLDER_LIMITS,
  GLAD_MEDIA,
  PACKAGE_ENTRY,
  readerReads,
} from '../src/package-entries'
import { packageFormat, setPackageFormats } from '../src/package-formats'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from '../src/zip-head'

describe('package entries', () => {
  it("a manifest names the entries its package's reader reads, and no other", () => {
    const doc = readerReads(GLADDOC_MIMETYPE, {
      parts: [{ file: 'body.gdt' }, { dir: 'comments' }, { entities: 'styles' }, null],
    })
    for (const path of [
      'mimetype',
      'document.json',
      'body.gdt',
      'comments/0001.gdt',
      'styles/Heading1.xml',
      'raw/0123456789abcdef.xml',
      'media/a.png',
    ])
      expect(doc(path), path).toBe(true)
    for (const path of ['notes.txt', 'comments/x.json', 'styles/a.gdt', 'raw/1.xml'])
      expect(doc(path), path).toBe(false)
    const sheet = readerReads(GLADSHEET_MIMETYPE, {})
    expect(sheet('sheets/k3f9qa.gst')).toBe(true)
    expect(sheet('notes.txt')).toBe(false)
    expect(PACKAGE_ENTRY[GLADSHEET_MIMETYPE]!.test('workbook.json')).toBe(true)
    const glad = readerReads(GLAD_MIMETYPE, {})
    expect(glad('pages/p1.json') && glad('media/0123456789abcdef.png')).toBe(true)
    expect(glad('media/cover.png') || glad('notes.txt')).toBe(false)
    expect(GLAD_MEDIA.test('media/0123456789abcdef.webp')).toBe(true)
    expect(readerReads('application/zip', {})('mimetype')).toBe(false)
  })

  it('the folder limits are the limits each package is read again within', () => {
    // a .gladdoc and a .gladsheet are opened as their ZIP form, within the codec's limits
    for (const mimetype of [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE])
      expect(FOLDER_LIMITS[mimetype]).toEqual(DEFAULT_ZIP_LIMITS)
    expect(FOLDER_LIMITS[GLAD_MIMETYPE]).toEqual({
      maxParts: 20_000,
      maxPartBytes: 1024 ** 3,
      maxTotalBytes: 2 * 1024 ** 3,
    })
  })

  it('a format reads only the manifest and the text entries its reader reads, never a medium', async () => {
    const read: string[] = []
    const bytes = new Map(
      Object.entries({
        mimetype: GLADDOC_MIMETYPE,
        'document.json': JSON.stringify({ parts: [{ file: 'body.gdt' }] }),
        'body.gdt': 'text',
        'notes.txt': 'a note naming media/0123456789abcdef.png',
        'big.txt': 'x',
        'media/0123456789abcdef.png': 'png',
      }).map(([name, text]) => [name, new TextEncoder().encode(text)]),
    )
    const seen: string[][] = []
    const format = checkedFormat({
      mimetype: GLADDOC_MIMETYPE,
      manifest: 'document.json',
      listedEntries: (entries) => {
        seen.push([...entries.keys()])
        return new Set(entries.keys())
      },
      check: (entries) => {
        seen.push([...entries.keys()])
        return []
      },
      isText: (name) => /\.(json|gdt|txt)$|^mimetype$/.test(name),
    })
    const listing = {
      names: [...bytes.keys()],
      read: async (path: string) => {
        read.push(path)
        return bytes.get(path)!
      },
    }
    await format.listedEntries(listing)
    await format.refuses(listing)
    expect(new Set(read)).toEqual(new Set(['mimetype', 'document.json', 'body.gdt']))
    // a file the reader does not read is no reference source of the check
    for (const names of seen)
      expect(names.sort()).toEqual(
        ['body.gdt', 'document.json', 'media/0123456789abcdef.png', 'mimetype'].sort(),
      )
  })

  it('a manifest that cannot be read once is no manifest that names nothing', async () => {
    const listedEntries = vi.fn(() => new Set<string>())
    const format = checkedFormat({
      mimetype: GLADDOC_MIMETYPE,
      manifest: 'document.json',
      listedEntries,
      check: () => [],
      isText: () => true,
    })
    const late = () => {
      const bytes = new TextEncoder().encode('{"parts":[{"file":"body.gdt"}]}')
      const read = vi.fn(async () => bytes).mockRejectedValueOnce(new Error('late'))
      return { names: ['document.json', 'body.gdt'], read }
    }
    await expect(format.listedEntries(late())).rejects.toThrow('late')
    expect(await format.refuses(late())).toBe('late')
    expect(listedEntries).not.toHaveBeenCalled()
  })

  it("a format's check refuses a malformed media name; only a hash it cannot see is skipped", async () => {
    const issues = [
      { severity: 'error', code: 'media', path: 'media/0123456789abcdef.png', message: 'hash' },
    ]
    const format = (found: typeof issues) =>
      checkedFormat({
        mimetype: GLADDOC_MIMETYPE,
        manifest: 'document.json',
        listedEntries: () => null,
        check: () => found,
        isText: () => false,
      })
    const listing = { names: [], read: async () => new Uint8Array() }
    expect(await format(issues).refuses(listing)).toBeUndefined()
    const bad = [{ severity: 'error', code: 'media', path: 'media/cover.png', message: 'bad name' }]
    expect(await format(bad).refuses(listing)).toMatch(/media\/cover\.png/)
  })

  it("the shell's table gives each format, loaded when a save first asks", async () => {
    let loads = 0
    const stand = { listedEntries: async () => null, refuses: async () => undefined }
    setPackageFormats(async () => ({
      [GLADDOC_MIMETYPE]: async () => {
        loads++
        return stand
      },
    }))
    expect(loads).toBe(0)
    expect(await packageFormat(GLADDOC_MIMETYPE)).toBe(stand)
    expect(await packageFormat(GLAD_MIMETYPE)).toBeUndefined()
  })

  it("the shell's table, set at startup, loads none of the folder checks", () => {
    // the shell imports it in its first JavaScript; a run-time import here would put the
    // readers' rules (package-entries) in Home's first load (docs/spec/shell.md, No editor
    // before the first open)
    const source = readFileSync(new URL('../src/package-formats.ts', import.meta.url), 'utf8')
    const imports = source.match(/^import\b.*$/gm) ?? []
    expect(imports.filter((line) => !/^import type\b/.test(line))).toEqual([])
  })
})
