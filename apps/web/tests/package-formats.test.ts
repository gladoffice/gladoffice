// SPDX-License-Identifier: Apache-2.0
// The shell's one table of package formats (docs/spec/gladdoc.md, Ownership): a fresh session
// that opened a folder and edited the document saves it with the codec the table loads, no
// editor frame having loaded anything.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { docxToGladdoc } from '@gladoffice/gladdoc'
import { xlsxToGladsheet } from '@gladoffice/gladsheet'
import {
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
  type PackageDirectory,
  type PackageFiles,
} from '@gladoffice/platform/package-folder'
import { PACKAGE_FORMATS } from '../src/package-formats'
import { gladFile, page } from './glad-file'

/** A folder in memory, as a browser's directory handle gives one. */
class Folder implements PackageDirectory {
  readonly entries = new Map<string, Uint8Array | Folder>()
  constructor(readonly name = 'root') {}
  async list() {
    return [...this.entries].map(([name, value]) => ({
      name,
      kind: value instanceof Folder ? ('directory' as const) : ('file' as const),
    }))
  }
  async size(name: string) {
    return (this.entries.get(name) as Uint8Array).length
  }
  async read(name: string) {
    const value = this.entries.get(name)
    if (!(value instanceof Uint8Array)) throw new DOMException(name, 'NotFoundError')
    return value.slice()
  }
  async write(name: string, bytes: Uint8Array) {
    this.entries.set(name, bytes.slice())
  }
  async remove(name: string) {
    this.entries.delete(name)
  }
  async directory(name: string, create = false) {
    const value = this.entries.get(name)
    if (value instanceof Folder) return value
    if (!create || value) throw new DOMException(name, 'NotFoundError')
    const made = new Folder(name)
    this.entries.set(name, made)
    return made
  }
}

const fixture = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/${path}`, import.meta.url)))
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)
const encoded = (value: string) => new TextEncoder().encode(value)

/** the entries with the first entry `pick` finds changed by `edit` */
function edited(
  entries: PackageFiles,
  pick: (path: string) => boolean,
  edit: (text: string) => string,
): PackageFiles {
  const path = [...entries.keys()].find(pick)!
  return new Map(entries).set(path, encoded(edit(text(entries.get(path)))))
}

describe("the shell's package formats", () => {
  it('names a format for each package folder kind', () => {
    expect(Object.keys(PACKAGE_FORMATS).sort()).toEqual([
      'application/vnd.gladoffice.design+zip',
      'application/vnd.gladoffice.document+zip',
      'application/vnd.gladoffice.spreadsheet+zip',
    ])
  })

  it('a fresh session edits an existing folder and saves it', async () => {
    const book = xlsxToGladsheet(fixture('sheets/01-number-formats.xlsx'))
    const design = unpackPackage(await gladFile())
    const cases: [PackageFiles, PackageFiles][] = [
      [
        docxToGladdoc(fixture('docs/01-styles-headings.docx')),
        edited(
          docxToGladdoc(fixture('docs/01-styles-headings.docx')),
          (path) => path === 'text/document.gdt',
          (body) => body.replace('Northwind Operations Review', 'Northwind Review'),
        ),
      ],
      [
        book,
        edited(
          book,
          (path) => path.endsWith('.gst') && text(book.get(path)).includes('width=34.7109375'),
          (sheet) => sheet.replace('width=34.7109375', 'width=40'),
        ),
      ],
      [
        design,
        unpackPackage(
          await gladFile({ pages: [{ ...page, background: '#000000' }], name: 'Edited' }),
        ),
      ],
    ]
    for (const [first, second] of cases) {
      const folder = new Folder()
      await writePackageFolder(folder, first)
      // the edit: the changed file is written over, the folder opens as the new document
      const saved = await writePackageFolder(folder, second)
      expect(saved.written.length).toBeGreaterThan(0)
      const opened = await readPackageFolder(folder)
      for (const [path, bytes] of second) expect(text(opened.get(path)), path).toBe(text(bytes))
    }
  })
})
