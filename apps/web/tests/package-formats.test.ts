// SPDX-License-Identifier: Apache-2.0
// The shell's one table of package formats (docs/spec/gladdoc.md, Ownership): a fresh session
// that opened a folder and edited the document saves it with the codec the table loads, no
// editor frame having loaded anything.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkGladdoc, docxToGladdoc } from '@gladoffice/gladdoc'
import { xlsxToGladsheet } from '@gladoffice/gladsheet'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from '@gladoffice/platform/zip-head'
import {
  openPackageFolder,
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
  type PackageDirectory,
  type PackageFiles,
} from '@gladoffice/platform/package-folder'
import { setPackageFormats } from '@gladoffice/platform/package-formats'
import { PACKAGE_FORMATS } from '../src/package-formats'
import { gladFile, page } from './glad-file'

setPackageFormats(async () => PACKAGE_FORMATS)

/** A folder in memory, as a browser's directory handle gives one. */
class Folder implements PackageDirectory {
  readonly entries = new Map<string, Uint8Array | Folder>()
  constructor(
    readonly name = 'root',
    readonly prefix = '',
    /** every file read, by its path; a file's size by its path, as its metadata gives it */
    readonly log = { reads: [] as string[], sizes: new Map<string, number>() },
  ) {}
  async list() {
    return [...this.entries].map(([name, value]) => ({
      name,
      kind: value instanceof Folder ? ('directory' as const) : ('file' as const),
    }))
  }
  async size(name: string) {
    return this.log.sizes.get(this.prefix + name) ?? (this.entries.get(name) as Uint8Array).length
  }
  async read(name: string) {
    this.log.reads.push(this.prefix + name)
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
    const made = new Folder(name, `${this.prefix}${name}/`, this.log)
    this.entries.set(name, made)
    return made
  }
}

const fixture = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/${path}`, import.meta.url)))
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)
const FOLDER_KINDS = [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE, GLAD_MIMETYPE]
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
      'application/vnd.gladoffice.image+zip',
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

  it('a folder over its limits by the listed sizes is refused from the listing: only the manifest is read', async () => {
    const folder = new Folder()
    const entries = docxToGladdoc(fixture('docs/01-styles-headings.docx'))
    await writePackageFolder(folder, entries)
    // every owned file but the manifest 200 MiB by its metadata: over a .gladdoc's 512 MiB
    // in all, each under its 256 MiB
    const owned = [...entries.keys()].filter((p) => p !== 'mimetype' && p !== 'document.json')
    expect(owned.length).toBeGreaterThan(2)
    for (const path of owned) folder.log.sizes.set(path, 200 * 1024 ** 2)
    await folder.write('notes.txt', encoded('mine'))
    folder.log.reads.length = 0
    await expect(openPackageFolder(folder, FOLDER_KINDS)).rejects.toMatchObject({
      code: 'io-error',
    })
    // and whether a cut-off save left its note
    expect(folder.log.reads.filter((path) => path !== 'mimetype')).toEqual([
      '.gladoffice-save',
      'document.json',
    ])
  })

  /** `folder`'s folder `at` with `name` listed first or last among its entries */
  const listedWith = (at: Folder, name: string, bytes: Uint8Array | Folder, first: boolean) => {
    const held = [...at.entries]
    at.entries.clear()
    for (const [key, value] of first
      ? [[name, bytes] as const, ...held]
      : [...held, [name, bytes] as const])
      at.entries.set(key, value)
  }

  it('a sheet twin inside the reader’s space refuses the open, in either listing order', async () => {
    const book = xlsxToGladsheet(fixture('sheets/08-formulas-basic-shared.xlsx'))
    for (const first of [true, false]) {
      const folder = new Folder()
      await writePackageFolder(folder, book)
      const sheets = (await folder.directory('sheets')) as Folder
      const real = [...sheets.entries.keys()][0]!
      listedWith(sheets, real.toUpperCase(), encoded('#sheet name=Stray\n'), first)
      await expect(openPackageFolder(folder, FOLDER_KINDS)).rejects.toThrow(
        /differ only in letter case/,
      )
    }
  })

  it('a page twin inside the reader’s space refuses the open, in either listing order', async () => {
    const design = unpackPackage(await gladFile())
    const named = [...design.keys()].find((path) => /^pages\/[^/]+\.json$/.test(path))!
    const stem = named.slice('pages/'.length, -'.json'.length)
    const twin = stem === stem.toUpperCase() ? stem.toLowerCase() : stem.toUpperCase()
    for (const first of [true, false]) {
      const folder = new Folder()
      await writePackageFolder(folder, design)
      const pages = (await folder.directory('pages')) as Folder
      listedWith(pages, `${twin}.json`, encoded('{"stray":true}'), first)
      await expect(openPackageFolder(folder, FOLDER_KINDS)).rejects.toThrow(
        /differ only in letter case/,
      )
    }
  })

  it('an empty folder twin of a part folder refuses the open, never drops the part', async () => {
    for (const [fixturePath, twin] of [
      ['docs/01-styles-headings.docx', 'DOCUMENT.JSON'],
      ['docs/13-comments.docx', 'COMMENTS'],
    ] as const) {
      const folder = new Folder()
      await writePackageFolder(folder, docxToGladdoc(fixture(fixturePath)))
      const named = [...folder.entries.keys()].find((name) => name.toUpperCase() === twin)
      expect(named, twin).toBeDefined()
      // listed before the real one: an empty folder, or a stray manifest
      const stray = twin.endsWith('.JSON')
        ? encoded('{}')
        : new Folder(twin, `${twin}/`, folder.log)
      listedWith(folder, twin, stray, true)
      await expect(openPackageFolder(folder, FOLDER_KINDS)).rejects.toThrow(
        /differ only in letter case/,
      )
    }
  })

  it('unrelated twins beside the package refuse the open from the listing, nothing read', async () => {
    const folder = new Folder()
    await writePackageFolder(folder, docxToGladdoc(fixture('docs/01-styles-headings.docx')))
    const notes = (await folder.directory('notes', true)) as Folder
    notes.entries.set('Backup.txt', encoded('a'))
    notes.entries.set('backup.txt', encoded('b'))
    folder.log.reads.length = 0
    await expect(openPackageFolder(folder, FOLDER_KINDS)).rejects.toThrow(
      /differ only in letter case: "notes\/Backup\.txt" and "notes\/backup\.txt"\. Rename one/,
    )
    expect(folder.log.reads.filter((path) => path !== 'mimetype')).toEqual([])
  })

  it('two files the manifest both names, differing only in letter case, refuse the open', async () => {
    const folder = new Folder()
    await writePackageFolder(folder, docxToGladdoc(fixture('docs/01-styles-headings.docx')))
    const text = (await folder.directory('parts', true)) as Folder
    // everything below parts/ is the document's: both spellings are named
    text.entries.set('Note.gdt', encoded('a\n'))
    text.entries.set('note.gdt', encoded('b\n'))
    await expect(openPackageFolder(folder, FOLDER_KINDS)).rejects.toThrow(/letter case/)
  })

  it('a note beside the package is never the editor’s: an unchanged save and the reopen work', async () => {
    const kinds: PackageFiles[] = [
      docxToGladdoc(fixture('docs/06-images-inline.docx')),
      xlsxToGladsheet(fixture('sheets/01-number-formats.xlsx')),
      unpackPackage(await gladFile()),
    ]
    for (const entries of kinds) {
      const folder = new Folder()
      await writePackageFolder(folder, entries)
      await folder.write('notes.txt', encoded('Summary\n=======\n'))
      const opened = await openPackageFolder(folder, FOLDER_KINDS)
      expect(opened.has('notes.txt')).toBe(false)
      expect([...opened.keys()].sort()).toEqual([...entries.keys()].sort())
      // Save without an edit: the editor gives back what it opened
      const saved = await writePackageFolder(folder, opened)
      expect(saved.written).toEqual([])
      expect(text(await folder.read('notes.txt'))).toBe('Summary\n=======\n')
      const again = await openPackageFolder(folder, FOLDER_KINDS)
      expect([...again.keys()].sort()).toEqual([...entries.keys()].sort())
    }
    // and the Docs reader opens it with the note there
    const doc = new Folder()
    await writePackageFolder(doc, docxToGladdoc(fixture('docs/06-images-inline.docx')))
    await doc.write('notes.txt', encoded('Summary\n=======\n'))
    const files = await readPackageFolder(doc)
    expect(checkGladdoc(files).filter((issue) => issue.severity === 'error')).toEqual([])
  })
})
