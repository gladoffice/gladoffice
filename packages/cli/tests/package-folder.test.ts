// SPDX-License-Identifier: Apache-2.0
// The folder form of a package (docs/spec/gladdoc.md, Conventions shared with .glad).
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { checkGladdoc, docxToGladdoc, gladdocFolderFormat, packGladdoc } from '@gladoffice/gladdoc'
import { GLADDOC_MIMETYPE } from '@gladoffice/gladdoc/sniff'
import { gladsheetFolderFormat, packGladsheet, xlsxToGladsheet } from '@gladoffice/gladsheet'
import type { PackageFormat } from '@gladoffice/platform/package-entries'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { describe, expect, it, vi } from 'vitest'
import { isGladFolder } from '../src/fs'
import {
  GLAD_LIMITS,
  readOwnedFolder,
  readPackageFolder,
  writePackage,
  writePackageFolder,
} from '../src/package-folder'
import { packageForm } from '../src/sniff'
import { run, tempDir } from './helpers'

const bytes = (text: string) => new TextEncoder().encode(text)
/** a previous manifest that lists every file the folder holds */
const everyFile: PackageFormat = {
  listedEntries: async ({ names }) => new Set(names),
  refuses: async () => undefined,
}
/** a format whose previous manifest lists what `listed` gives, after it ran */
const listing = (listed: (names: readonly string[]) => Set<string>): PackageFormat => ({
  listedEntries: async ({ names }) => listed(names),
  refuses: async () => undefined,
})
/** a format whose reader reads no previous package */
const noPackage: PackageFormat = { listedEntries: async () => null, refuses: async () => undefined }
const REPO = resolve(__dirname, '../../..')
const fixture = (path: string) => new Uint8Array(readFileSync(join(REPO, path)))
const canChmod = process.platform !== 'win32' && process.getuid?.() !== 0

describe('package folders with the production codecs', () => {
  it('a .gladdoc save removes only what its manifest references, never another manifest', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const first = docxToGladdoc(fixture('fixtures/docs/06-images-inline.docx'))
    await writePackage(dir, first, 'folder', packGladdoc, gladdocFolderFormat)
    writeFileSync(join(dir, 'workbook.json'), '{}\n')
    for (const folder of ['raw', 'media']) mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(join(dir, 'raw', '0123456789abcdef.xml'), '<w:p/>\n')
    writeFileSync(join(dir, 'media', '0123456789abcdef.png'), 'x')
    // saved again with another document: what the old manifest named goes, nothing else
    const second = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    const r = await writePackage(dir, second, 'folder', packGladdoc, gladdocFolderFormat)
    expect(r.removed).not.toContain('workbook.json')
    expect(readFileSync(join(dir, 'workbook.json'), 'utf-8')).toBe('{}\n')
    expect(existsSync(join(dir, 'raw', '0123456789abcdef.xml'))).toBe(true)
    expect(existsSync(join(dir, 'media', '0123456789abcdef.png'))).toBe(true)
    // and the same document again writes nothing
    const again = await writePackage(dir, second, 'folder', packGladdoc, gladdocFolderFormat)
    expect(again.written).toEqual([])
  })

  it('copies a save cut short left are gone after the next save, but not while it may still run', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const entries = docxToGladdoc(fixture('fixtures/docs/06-images-inline.docx'))
    const save = () => writePackage(dir, entries, 'folder', packGladdoc, gladdocFolderFormat)
    await save()
    const names = ['.gladoffice-save-7', '.gladoffice-save-mine']
    for (const name of names) writeFileSync(join(dir, 'media', name), 'half')
    mkdirSync(join(dir, 'notes'))
    writeFileSync(join(dir, 'notes', names[0]!), 'mine')
    const there = () => names.filter((name) => existsSync(join(dir, 'media', name)))
    writeFileSync(join(dir, '.gladoffice-save'), `${Date.now()}\n`)
    await save()
    expect(there()).toEqual(names)
    writeFileSync(join(dir, '.gladoffice-save'), '0\n')
    await save()
    expect(there()).toEqual(['.gladoffice-save-mine'])
    expect(existsSync(join(dir, 'notes', names[0]!))).toBe(true)
  })

  it('a note naming a removed picture is kept, and the folder opens again', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const first = docxToGladdoc(fixture('fixtures/docs/06-images-inline.docx'))
    await writePackage(dir, first, 'folder', packGladdoc, gladdocFolderFormat)
    const picture = [...first.keys()].find((path) => path.startsWith('media/'))!
    writeFileSync(join(dir, 'notes.txt'), `see ${picture}\n`)
    const second = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    const r = await writePackage(dir, second, 'folder', packGladdoc, gladdocFolderFormat)
    expect(r.removed).toContain(picture)
    expect(readFileSync(join(dir, 'notes.txt'), 'utf-8')).toBe(`see ${picture}\n`)
    const opened = readPackageFolder(dir)
    expect(checkGladdoc(opened).filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it.skipIf(!canChmod)(
    'a save never reads a medium it keeps or a file it does not own',
    async () => {
      const dir = join(tempDir(), 'doc.gladdoc')
      const files = docxToGladdoc(fixture('fixtures/docs/06-images-inline.docx'))
      await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
      const picture = [...files.keys()].find((path) => path.startsWith('media/'))!
      writeFileSync(join(dir, 'video.bin'), 'frames')
      // unreadable: a read of either would fail the save
      for (const path of [picture, 'video.bin']) chmodSync(join(dir, ...path.split('/')), 0)
      try {
        const r = await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
        expect(r.written).toEqual([])
      } finally {
        for (const path of [picture, 'video.bin']) chmodSync(join(dir, ...path.split('/')), 0o644)
      }
    },
  )

  it('a medium of another size under its name is written again: a damaged one repaired', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const files = docxToGladdoc(fixture('fixtures/docs/06-images-inline.docx'))
    await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
    const picture = [...files.keys()].find((path) => path.startsWith('media/'))!
    writeFileSync(join(dir, ...picture.split('/')), '')
    const r = await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
    expect(r.written).toEqual([picture])
    expect(new Uint8Array(readFileSync(join(dir, ...picture.split('/'))))).toEqual(
      files.get(picture),
    )
  })

  it.skipIf(!canChmod)(
    'convert --force over a folder never reads a file the document does not own',
    async () => {
      for (const [input, name] of [
        ['fixtures/docs/02-lists.docx', 'doc.gladdoc'],
        ['fixtures/sheets/01-number-formats.xlsx', 'book.gladsheet'],
      ] as const) {
        const dir = join(tempDir(), name)
        expect((await run(['convert', join(REPO, input), `${dir}/`])).code).toBe(0)
        writeFileSync(join(dir, 'notes.bin'), 'mine')
        chmodSync(join(dir, 'notes.bin'), 0)
        try {
          const again = await run(['convert', join(REPO, input), `${dir}/`, '--force', '--json'])
          expect(again.code, again.stderr || again.stdout).toBe(0)
        } finally {
          chmodSync(join(dir, 'notes.bin'), 0o644)
        }
        expect(readFileSync(join(dir, 'notes.bin'), 'utf-8')).toBe('mine')
      }
    },
  )

  it.skipIf(!canChmod)(
    'an unreadable or oversized file beside a package folder never fails apply, info or check',
    async () => {
      const ops = join(tempDir(), 'ops.json')
      writeFileSync(
        ops,
        JSON.stringify([{ op: 'insertContent', afterBlockIndex: -1, html: '<p>Hi</p>' }]),
      )
      const cells = join(tempDir(), 'cells.json')
      writeFileSync(cells, JSON.stringify([{ cell: 'A1', value: 7 }]))
      for (const [input, name, apply, check] of [
        ['fixtures/docs/02-lists.docx', 'doc.gladdoc', ['docs', 'apply', '--ops', ops], 'gladdoc'],
        [
          'fixtures/sheets/01-number-formats.xlsx',
          'book.gladsheet',
          ['sheet', 'apply', '--cells', cells],
          'gladsheet',
        ],
      ] as const) {
        const dir = join(tempDir(), name)
        expect((await run(['convert', join(REPO, input), `${dir}/`])).code).toBe(0)
        writeFileSync(join(dir, 'notes.bin'), 'mine')
        chmodSync(join(dir, 'notes.bin'), 0)
        // over the folder's 256 MiB a file, by its size on disk (sparse: nothing is written)
        writeFileSync(join(dir, 'backup.bin'), '')
        truncateSync(join(dir, 'backup.bin'), 257 * 1024 * 1024)
        try {
          // (info reads a .gladdoc; it has no .gladsheet form)
          for (const args of [
            [apply[0], apply[1], dir, ...apply.slice(2), '--json'],
            ...(check === 'gladdoc' ? [['info', dir, '--json']] : []),
            [check, 'check', dir, '--json'],
          ]) {
            const r = await run(args)
            expect(r.code, `${args.join(' ')}: ${r.stderr || r.stdout}`).toBe(0)
          }
        } finally {
          chmodSync(join(dir, 'notes.bin'), 0o644)
        }
        expect(readFileSync(join(dir, 'notes.bin'), 'utf-8')).toBe('mine')
        expect(statSync(join(dir, 'backup.bin')).size).toBe(257 * 1024 * 1024)
      }
    },
  )

  it('a previous package over its limits by the listed sizes owns nothing: refused, nothing removed', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const images = 'fixtures/docs/06-images-inline.docx'
    expect((await run(['convert', join(REPO, images), `${dir}/`])).code).toBe(0)
    const picture = readdirSync(join(dir, 'media'))[0]!
    // over the 256 MiB a file of a .gladdoc, by its size on disk (sparse: nothing is written)
    truncateSync(join(dir, 'media', picture), 257 * 1024 * 1024)
    const other = await run([
      'convert',
      join(REPO, 'fixtures/docs/02-lists.docx'),
      `${dir}/`,
      '--force',
      '--json',
    ])
    expect(other.code).not.toBe(0)
    expect(existsSync(join(dir, 'media', picture))).toBe(true)
  })

  it('a previous package over its entry limit with its folders counted owns nothing: nothing removed', async () => {
    const dir = join(tempDir(), 'pkg')
    const big = { maxParts: 100, maxPartBytes: 1024, maxTotalBytes: 4096 }
    // 4 files and 3 folders: 7 entries, over 6, though only 4 files
    const first = new Map([
      ['mimetype', bytes('application/x-test')],
      ['a/1.txt', bytes('1')],
      ['b/1.txt', bytes('1')],
      ['c/1.txt', bytes('1')],
    ])
    await writePackageFolder(dir, first, big, everyFile)
    const limits = { ...big, maxParts: 6 }
    const smaller = new Map([['mimetype', bytes('application/x-test')]])
    await expect(writePackageFolder(dir, smaller, limits, everyFile)).rejects.toThrow()
    expect(existsSync(join(dir, 'b', '1.txt'))).toBe(true)
  })

  it('a save that leaves the folder exactly at what a listing walks is made, emptied folders taken off', async () => {
    const dir = join(tempDir(), 'pkg')
    const limits = { maxParts: 100, maxPartBytes: 1024, maxTotalBytes: 4096, maxListed: 12 }
    const own = (names: readonly string[]) => new Set(names.filter((n) => !n.startsWith('notes/')))
    const mime = bytes('application/x-test')
    const first = new Map([
      ['mimetype', mime],
      ['a.txt', bytes('a')],
      ['media/p.png', bytes('p')],
    ])
    await writePackageFolder(dir, first, limits, listing(own))
    mkdirSync(join(dir, 'notes'))
    // mimetype, a.txt, media/, media/p.png, notes/ and 7 notes: 12, the walk's bound
    for (let i = 0; i < 7; i++) writeFileSync(join(dir, 'notes', `${i}.txt`), 'n')
    // the picture goes and media/ with it, two files come: 12 again
    const second = new Map([
      ['mimetype', mime],
      ['a.txt', bytes('a')],
      ['b.txt', bytes('b')],
      ['c.txt', bytes('c')],
    ])
    await writePackageFolder(dir, second, limits, listing(own))
    expect(existsSync(join(dir, 'media'))).toBe(false)
    expect(readFileSync(join(dir, 'c.txt'), 'utf-8')).toBe('c')
    expect(await readOwnedFolder(dir, listing(own), limits)).toBeDefined()
  })

  it('a save never leaves the folder over what a listing walks', async () => {
    const dir = join(tempDir(), 'pkg')
    const limits = { maxParts: 100, maxPartBytes: 1024, maxTotalBytes: 4096, maxListed: 12 }
    const own = (names: readonly string[]) => new Set(names.filter((n) => !n.startsWith('notes/')))
    const entries = new Map([
      ['mimetype', bytes('application/x-test')],
      ['a.txt', bytes('a')],
    ])
    await writePackageFolder(dir, entries, limits, listing(own))
    mkdirSync(join(dir, 'notes'))
    // 2 files, a folder and 9 notes: 12, the walk's bound
    for (let i = 0; i < 9; i++) writeFileSync(join(dir, 'notes', `${i}.txt`), 'n')
    await expect(
      writePackageFolder(dir, new Map(entries).set('b.txt', bytes('b')), limits, listing(own)),
    ).rejects.toThrow(/more than 12/)
    expect(existsSync(join(dir, 'b.txt'))).toBe(false)
    expect(await readOwnedFolder(dir, listing(own), limits)).toBeDefined()
  })

  it('case twins anywhere in the folder refuse the read and the save, naming both', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
    // a case-insensitive volume holds one file under both names: nothing to refuse there
    mkdirSync(join(dir, 'notes'))
    writeFileSync(join(dir, 'notes', 'Backup.txt'), 'a')
    if (existsSync(join(dir, 'notes', 'backup.txt'))) return
    writeFileSync(join(dir, 'notes', 'backup.txt'), 'b')
    await expect(readOwnedFolder(dir, gladdocFolderFormat)).rejects.toThrow(
      /differ only in letter case: notes\/Backup\.txt and notes\/backup\.txt — rename one/,
    )
    await expect(
      writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat),
    ).rejects.toThrow(/differ only in letter case/)
  })

  it('a name that reads as a path separator refuses the read and the convert, nothing removed', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
    mkdirSync(join(dir, 'parts', 'word'), { recursive: true })
    writeFileSync(join(dir, 'parts', 'word', 'extra.bin'), 'a')
    // U+FF0F reads as `/`: the same path as the file above, on a normalising volume
    writeFileSync(join(dir, 'parts', 'word／extra.bin'), 'b')
    await expect(readOwnedFolder(dir, gladdocFolderFormat)).rejects.toThrow(
      /reads as a path separator: parts\/word／extra\.bin — rename it/,
    )
    const other = docxToGladdoc(fixture('fixtures/docs/01-styles-headings.docx'))
    await expect(
      writePackage(dir, other, 'folder', packGladdoc, gladdocFolderFormat),
    ).rejects.toThrow(/reads as a path separator/)
    expect(existsSync(join(dir, 'parts', 'word', 'extra.bin'))).toBe(true)
    expect(existsSync(join(dir, 'parts', 'word／extra.bin'))).toBe(true)
  })

  it('a save whose own name reads as a path separator is refused, nothing written', async () => {
    const dir = join(tempDir(), 'pkg')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('application/x-test')],
          ['parts/customXml/invoice／2026.bin', bytes('x')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/reads as a path separator: parts\/customXml\/invoice／2026\.bin/)
    expect(existsSync(join(dir, 'mimetype'))).toBe(false)
  })

  it('a part whose UTF-8 name holds a real U+FFFD is the package’s like any other', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
    mkdirSync(join(dir, 'parts', 'customXml'), { recursive: true })
    writeFileSync(join(dir, 'parts', 'customXml', 'copy�.bin'), 'kept')
    const owned = await readOwnedFolder(dir, gladdocFolderFormat)
    expect(owned?.has('parts/customXml/copy�.bin')).toBe(true)
  })

  it.skipIf(process.platform === 'win32')(
    'a link anywhere in the folder refuses the read and the save, nothing removed',
    async () => {
      const dir = join(tempDir(), 'doc.gladdoc')
      const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
      await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
      symlinkSync(join(dir, 'mimetype'), join(dir, 'notes／old'))
      await expect(readOwnedFolder(dir, gladdocFolderFormat)).rejects.toThrow(
        /notes／old is a link, a special file or has a name GladOffice can't read — move it out of the folder/,
      )
      const other = docxToGladdoc(fixture('fixtures/docs/01-styles-headings.docx'))
      await expect(
        writePackage(dir, other, 'folder', packGladdoc, gladdocFolderFormat),
      ).rejects.toThrow(/move it out of the folder/)
      expect(lstatSync(join(dir, 'notes／old')).isSymbolicLink()).toBe(true)
      expect(existsSync(join(dir, 'document.json'))).toBe(true)
    },
  )

  it.skipIf(process.platform !== 'linux')(
    'a name that is not UTF-8 refuses the read and the save, nothing removed',
    async () => {
      const dir = join(tempDir(), 'doc.gladdoc')
      const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
      await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
      // beside a real `copy�.bin`, a `copy\xFF.bin` (not UTF-8), listed after it or not
      mkdirSync(join(dir, 'parts'), { recursive: true })
      writeFileSync(join(dir, 'parts', 'copy�.bin'), 'real')
      const raw = Buffer.concat([
        Buffer.from(`${dir}/parts/copy`),
        Buffer.from([0xff]),
        Buffer.from('.bin'),
      ])
      writeFileSync(raw, 'raw')
      await expect(readOwnedFolder(dir, gladdocFolderFormat)).rejects.toThrow(
        /can't read — move it out of the folder/,
      )
      await expect(
        writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat),
      ).rejects.toThrow(/move it out of the folder/)
      expect(readFileSync(raw, 'utf-8')).toBe('raw')
      expect(readFileSync(join(dir, 'parts', 'copy�.bin'), 'utf-8')).toBe('real')
    },
  )

  it('a name that starts with U+FEFF refuses the read and the save: a ZIP reader drops the mark', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    await writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat)
    // beside body.gdt, the same name after U+FEFF: one name once a ZIP's file names are decoded
    const marked = `${String.fromCharCode(0xfeff)}body.gdt`
    writeFileSync(join(dir, 'body.gdt'), 'plain')
    writeFileSync(join(dir, marked), 'marked')
    await expect(readOwnedFolder(dir, gladdocFolderFormat)).rejects.toThrow(
      `a name that starts with an invisible mark (U+FEFF): ${marked} — rename it`,
    )
    await expect(
      writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat),
    ).rejects.toThrow(/starts with an invisible mark/)
    expect(readFileSync(join(dir, marked), 'utf-8')).toBe('marked')
    // and a save of such a name, into an empty folder: refused before anything is written
    const empty = join(tempDir(), 'new.gladdoc')
    await expect(
      writePackage(
        empty,
        new Map(files).set(`parts/${marked}`, new TextEncoder().encode('n')),
        'folder',
        packGladdoc,
        gladdocFolderFormat,
      ),
    ).rejects.toThrow(/starts with an invisible mark/)
    expect(existsSync(join(empty, 'mimetype'))).toBe(false)
  })

  it.skipIf(!canChmod)(
    'an emptied folder the save cannot list stays, named, and the save stands',
    async () => {
      const dir = join(tempDir(), 'pkg')
      const own = (names: readonly string[]) => new Set(names)
      const mime = bytes('application/x-test')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', mime],
          ['parts/old/last.bin', bytes('x')],
        ]),
        undefined,
        listing(own),
      )
      // old/ can be written and entered, not listed: last.bin goes, old/ cannot be looked at
      const old = join(dir, 'parts', 'old')
      const plan = listing((names) => {
        chmodSync(old, 0o300)
        return own(names)
      })
      const said = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
      try {
        const saved = await writePackageFolder(dir, new Map([['mimetype', mime]]), undefined, plan)
        expect(saved.removed).toEqual(['parts/old/last.bin'])
        expect(said.mock.calls.join()).toMatch(
          /parts\/old: the folder the save emptied could not be listed/,
        )
      } finally {
        said.mockRestore()
        chmodSync(old, 0o755)
      }
    },
  )

  it('a convert into a folder holding case twins is refused, before its mimetype exists', async () => {
    const dir = join(tempDir(), 'out.gladdoc')
    mkdirSync(join(dir, 'raw'), { recursive: true })
    writeFileSync(join(dir, 'raw', '0123456789abcdef.xml'), '<w:p/>')
    if (existsSync(join(dir, 'raw', '0123456789ABCDEF.xml'))) return
    writeFileSync(join(dir, 'raw', '0123456789ABCDEF.xml'), '<w:p/>')
    const files = docxToGladdoc(fixture('fixtures/docs/02-lists.docx'))
    await expect(
      writePackage(dir, files, 'folder', packGladdoc, gladdocFolderFormat),
    ).rejects.toThrow(/differ only in letter case/)
    expect(existsSync(join(dir, 'mimetype'))).toBe(false)
  })

  it.skipIf(!canChmod)(
    'a folder the save keeps is never tried, whatever its parent’s permissions',
    async () => {
      const dir = join(tempDir(), 'pkg')
      const own = (names: readonly string[]) => new Set(names)
      const mime = bytes('application/x-test')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', mime],
          ['parts/word/a.txt', bytes('a')],
          ['parts/word/b.txt', bytes('b')],
        ]),
        undefined,
        listing(own),
      )
      // parts/ read-only, parts/word/ writable: b.txt goes, word/ stays
      chmodSync(join(dir, 'parts'), 0o555)
      try {
        await writePackageFolder(
          dir,
          new Map([
            ['mimetype', mime],
            ['parts/word/a.txt', bytes('a')],
          ]),
          undefined,
          listing(own),
        )
      } finally {
        chmodSync(join(dir, 'parts'), 0o755)
      }
      expect(readdirSync(join(dir, 'parts', 'word'))).toEqual(['a.txt'])
    },
  )

  it.skipIf(!canChmod)(
    'a folder the save leaves empty but cannot remove stays, named, and the save stands',
    async () => {
      const dir = join(tempDir(), 'pkg')
      const own = (names: readonly string[]) => new Set(names)
      const mime = bytes('application/x-test')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', mime],
          ['parts/old/a.txt', bytes('a')],
        ]),
        undefined,
        listing(own),
      )
      // parts/ read-only: the file in old/ goes, old/ itself cannot
      chmodSync(join(dir, 'parts'), 0o555)
      const said = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
      const next = new Map([['mimetype', mime]])
      try {
        await writePackageFolder(dir, next, undefined, listing(own))
        expect(said.mock.calls.join()).toMatch(/parts\/old.*could not be removed/)
        expect(readPackageFolder(dir)).toEqual(next)
      } finally {
        said.mockRestore()
        chmodSync(join(dir, 'parts'), 0o755)
      }
    },
  )

  it('files beside the package never count against its entry limit', async () => {
    const dir = join(tempDir(), 'pkg')
    const limits = { maxParts: 10, maxPartBytes: 1024, maxTotalBytes: 4096 }
    const own = (names: readonly string[]) => new Set(names.filter((n) => !n.startsWith('notes/')))
    const entries = new Map([
      ['mimetype', bytes('application/x-test')],
      ...[1, 2, 3, 4, 5].map((i) => [`parts/${i}.txt`, bytes(`${i}`)] as [string, Uint8Array]),
    ])
    await writePackageFolder(dir, entries, limits, listing(own))
    mkdirSync(join(dir, 'notes'))
    for (let i = 0; i < 20; i++) writeFileSync(join(dir, 'notes', `${i}.txt`), 'n')
    expect([...(await readOwnedFolder(dir, listing(own), limits))!.keys()]).toHaveLength(6)
    await writePackageFolder(dir, entries.set('parts/1.txt', bytes('one')), limits, listing(own))
    expect(readFileSync(join(dir, 'parts', '1.txt'), 'utf-8')).toBe('one')
    expect(readdirSync(join(dir, 'notes'))).toHaveLength(20)
  })

  it.skipIf(!canChmod)(
    'convert --force never reads the previous media: an unreadable picture is skipped at its size',
    async () => {
      const dir = join(tempDir(), 'doc.gladdoc')
      const images = join(REPO, 'fixtures/docs/06-images-inline.docx')
      expect((await run(['convert', images, `${dir}/`])).code).toBe(0)
      const picture = join(dir, 'media', readdirSync(join(dir, 'media'))[0]!)
      chmodSync(picture, 0)
      try {
        const again = await run(['convert', images, `${dir}/`, '--force', '--json'])
        expect(again.code, again.stderr || again.stdout).toBe(0)
      } finally {
        chmodSync(picture, 0o644)
      }
    },
  )

  it('a check never hashes an unused picture it did not read', async () => {
    const pictures = join(tempDir(), 'pictures.gladdoc')
    expect(
      (await run(['convert', join(REPO, 'fixtures/docs/06-images-inline.docx'), `${pictures}/`]))
        .code,
    ).toBe(0)
    const dir = join(tempDir(), 'doc.gladdoc')
    expect(
      (await run(['convert', join(REPO, 'fixtures/docs/02-lists.docx'), `${dir}/`])).code,
    ).toBe(0)
    mkdirSync(join(dir, 'media'), { recursive: true })
    // a picture a merge left behind, under its true name
    const name = readdirSync(join(pictures, 'media'))[0]!
    writeFileSync(join(dir, 'media', name), readFileSync(join(pictures, 'media', name)))
    const r = await run(['gladdoc', 'check', dir, '--json'])
    expect(r.code, r.stderr || r.stdout).toBe(0)
  })

  it('a .gladsheet save never removes a cache of a sheet that is not there, nor document.json', async () => {
    const dir = join(tempDir(), 'book.gladsheet')
    const files = xlsxToGladsheet(fixture('fixtures/sheets/08-formulas-basic-shared.xlsx'))
    await writePackage(dir, files, 'folder', packGladsheet, gladsheetFolderFormat)
    mkdirSync(join(dir, 'cache'), { recursive: true })
    writeFileSync(join(dir, 'cache', 'aaaaaa.tsv'), 'A1\tn\t1\n')
    writeFileSync(join(dir, 'document.json'), '{}\n')
    const other = xlsxToGladsheet(fixture('fixtures/sheets/01-number-formats.xlsx'))
    const r = await writePackage(dir, other, 'folder', packGladsheet, gladsheetFolderFormat)
    expect(r.removed).not.toContain('cache/aaaaaa.tsv')
    expect(readFileSync(join(dir, 'cache', 'aaaaaa.tsv'), 'utf-8')).toBe('A1\tn\t1\n')
    expect(readFileSync(join(dir, 'document.json'), 'utf-8')).toBe('{}\n')
  })

  it('a workbook.json its reader refuses owns nothing: the save is refused, nothing removed', async () => {
    const dir = join(tempDir(), 'book.gladsheet')
    mkdirSync(join(dir, 'media'), { recursive: true })
    writeFileSync(join(dir, 'mimetype'), 'application/vnd.gladoffice.spreadsheet+zip')
    writeFileSync(join(dir, 'workbook.json'), '{}')
    writeFileSync(join(dir, 'media', 'original.png'), 'mine')
    const files = xlsxToGladsheet(fixture('fixtures/sheets/08-formulas-basic-shared.xlsx'))
    await expect(
      writePackage(dir, files, 'folder', packGladsheet, gladsheetFolderFormat),
    ).rejects.toThrow(/save under another name/)
    expect(readFileSync(join(dir, 'workbook.json'), 'utf-8')).toBe('{}')
    expect(readFileSync(join(dir, 'media', 'original.png'), 'utf-8')).toBe('mine')
  })
})

describe('package folders', () => {
  it('a file the previous manifest does not list is refused at an incoming path even with the same bytes', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
    writeFileSync(join(dir, 'media.png'), 'ours')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media.png', bytes('ours')],
        ]),
        undefined,
        listing(() => new Set(['mimetype'])),
      ),
    ).rejects.toThrow(/media\.png.*save under another name/)
  })

  it('a file named by the hash of its bytes that holds them already counts as written; any other is refused', async () => {
    const picture = 'media/0123456789abcdef.png'
    const fragment = 'raw/0123456789abcdef.xml'
    const next = new Map([
      ['mimetype', bytes('m')],
      [picture, bytes('pixels')],
      [fragment, bytes('<a/>')],
    ])
    // the manifest there is the one from before the stopped save: it names neither
    const before = listing(() => new Set(['mimetype']))
    const stopped = async (left: Record<string, string>) => {
      const dir = join(tempDir(), 'doc.gladdoc')
      await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
      for (const [path, text] of Object.entries(left)) {
        mkdirSync(join(dir, path.split('/')[0]!), { recursive: true })
        writeFileSync(join(dir, path), text)
      }
      return dir
    }
    const dir = await stopped({ [picture]: 'pixels', [fragment]: '<a/>' })
    expect((await writePackageFolder(dir, next, undefined, before)).written).toEqual([])
    const cut = await stopped({ [picture]: '', [fragment]: '' })
    await writePackageFolder(cut, next, undefined, before)
    expect(readPackageFolder(cut)).toEqual(next)
    // other bytes, at the same size too, are someone's: kept, the save refused
    for (const [path, text] of [
      [picture, 'PIXELS'],
      [picture, 'more pixels'],
      [fragment, '<b/>'],
    ] as const) {
      const theirs = await stopped({ [path]: text })
      await expect(writePackageFolder(theirs, next, undefined, before)).rejects.toThrow(
        /save under another name/,
      )
      expect(readFileSync(join(theirs, path), 'utf-8')).toBe(text)
      expect(readdirSync(theirs).sort()).toEqual([path.split('/')[0]!, 'mimetype'].sort())
    }
  })

  it.skipIf(!canChmod)(
    'a file that cannot be removed leaves the folder as it was, and the save goes through later',
    async () => {
      const dir = join(tempDir(), 'doc.gladdoc')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['old/a.txt', bytes('a')],
          ['gone.txt', bytes('g')],
        ]),
      )
      // removed before old/a.txt fails, then put back with its own permissions
      chmodSync(join(dir, 'gone.txt'), 0o640)
      const next = new Map([
        ['mimetype', bytes('m\n')],
        ['b.txt', bytes('b')],
      ])
      const before = readPackageFolder(dir)
      // the removal of old/a.txt fails once the writes are done
      chmodSync(join(dir, 'old'), 0o555)
      try {
        await expect(writePackageFolder(dir, next, undefined, everyFile)).rejects.toThrow()
      } finally {
        chmodSync(join(dir, 'old'), 0o755)
      }
      expect(readPackageFolder(dir)).toEqual(before)
      expect(statSync(join(dir, 'gone.txt')).mode & 0o777).toBe(0o640)
      await writePackageFolder(dir, next, undefined, everyFile)
      expect(readPackageFolder(dir)).toEqual(next)
    },
  )

  it('a save run again after one that stopped without a note is refused over what it wrote', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const next = new Map([
      ['mimetype', bytes('m')],
      ['b.txt', bytes('b')],
    ])
    // the computer went off: what the save wrote is there, its manifest is not
    mkdirSync(dir)
    for (const [name, content] of next) writeFileSync(join(dir, name), content)
    await expect(writePackageFolder(dir, next, undefined, noPackage)).rejects.toThrow(
      /save under another name/,
    )
    expect(readdirSync(dir).sort()).toEqual(['b.txt', 'mimetype'])
  })

  it('a save run again after one that stopped goes through by its note, never over a changed file', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const next = new Map([
      ['mimetype', bytes('m')],
      ['b.txt', bytes('b')],
    ])
    const sha = (text: string) => createHash('sha256').update(text).digest('hex')
    mkdirSync(dir)
    for (const [name, content] of next) writeFileSync(join(dir, name), content)
    const note = (minutes: number) =>
      writeFileSync(
        join(dir, '.gladoffice-save'),
        `${sha('m')} mimetype\n${sha('b')} b.txt\n${Date.now() - minutes * 60_000}\n`,
      )
    // a young note may be a running save's
    note(1)
    await expect(writePackageFolder(dir, next, undefined, noPackage)).rejects.toThrow(
      /wait ten minutes.*save under another name/,
    )
    note(11)
    writeFileSync(join(dir, 'b.txt'), 'mine')
    await expect(writePackageFolder(dir, next, undefined, noPackage)).rejects.toThrow(
      /b\.txt.*save under another name/,
    )
    expect(readFileSync(join(dir, 'b.txt'), 'utf-8')).toBe('mine')
    writeFileSync(join(dir, 'b.txt'), 'b')
    next.set('b.txt', bytes('b2'))
    await writePackageFolder(dir, next, undefined, noPackage)
    expect(readFileSync(join(dir, 'b.txt'), 'utf-8')).toBe('b2')
    // what the stopped save had written whole, which no opening showed, is kept beside it
    const kept = `unsaved-${sha('b').slice(0, 8)}-b.txt`
    expect(readdirSync(dir).sort()).toEqual(['b.txt', 'mimetype', kept])
    expect(readFileSync(join(dir, kept), 'utf-8')).toBe('b')
    // cut off again after that copy, which the user has changed since
    writeFileSync(join(dir, 'b.txt'), 'b')
    writeFileSync(join(dir, kept), 'edited')
    note(11)
    await writePackageFolder(dir, next, undefined, noPackage)
    expect(readFileSync(join(dir, kept), 'utf-8')).toBe('edited')
  })

  it('a save refused because another began in the folder meanwhile is stale, exit 2', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const next = new Map([
      ['mimetype', bytes('m')],
      ['b.txt', bytes('b')],
    ])
    // the plan asks the format last, so the other save's note comes after the note was read
    const meanwhile: PackageFormat = {
      ...everyFile,
      refuses: async () => {
        writeFileSync(join(dir, '.gladoffice-save'), `${Date.now()}\n`)
        return undefined
      },
    }
    mkdirSync(dir)
    writeFileSync(join(dir, 'mimetype'), 'm')
    await expect(writePackageFolder(dir, next, undefined, meanwhile)).rejects.toMatchObject({
      exitCode: 2,
      reason: 'stale',
    })
    expect(readdirSync(dir).sort()).toEqual(['.gladoffice-save', 'mimetype'])
  })

  it('a new file whose name the walk skips is never written over: save under another name', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
    writeFileSync(join(dir, 'desktop.ini'), 'theirs')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['desktop.ini', bytes('ours')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/desktop\.ini.*save under another name/)
    expect(readFileSync(join(dir, 'desktop.ini'), 'utf-8')).toBe('theirs')
  })

  it('a package file another editor replaced after the plan is never written over', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['text.gdt', bytes('ours')],
      ]),
    )
    // the other editor saves text.gdt atomically while the previous manifest is read
    const meanwhile = listing((names) => {
      writeFileSync(join(dir, 'other.tmp'), 'theirs')
      renameSync(join(dir, 'other.tmp'), join(dir, 'text.gdt'))
      return new Set(names)
    })
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['text.gdt', bytes('ours, edited')],
        ]),
        undefined,
        meanwhile,
      ),
    ).rejects.toThrow(/text\.gdt/)
    expect(readFileSync(join(dir, 'text.gdt'), 'utf-8')).toBe('theirs')
  })

  it('writes only changed files, removes stale entries and keeps dot-files', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const first = new Map([
      ['mimetype', bytes('application/vnd.gladoffice.document+zip')],
      ['body/a.gdt', bytes('one\n')],
      ['comments/c1.json', bytes('{}\n')],
    ])
    // `mimetype` first, the parts by name, a manifest (none here) last
    expect((await writePackageFolder(dir, first)).written).toEqual([
      'mimetype',
      'body/a.gdt',
      'comments/c1.json',
    ])
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref\n')
    const kept = statSync(join(dir, 'mimetype')).mtimeMs

    const second = new Map([
      ['mimetype', first.get('mimetype')!],
      ['body/a.gdt', bytes('two\n')],
    ])
    const r = await writePackageFolder(dir, second, undefined, everyFile)
    expect(r).toEqual({ written: ['body/a.gdt'], removed: ['comments/c1.json'] })
    expect(statSync(join(dir, 'mimetype')).mtimeMs).toBe(kept)
    expect(existsSync(join(dir, 'comments'))).toBe(false)
    expect(readFileSync(join(dir, '.git', 'HEAD'), 'utf-8')).toBe('ref\n')
    expect(readPackageFolder(dir)).toEqual(second)
  })

  it('refuses an entry name that leaves the folder', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await expect(writePackageFolder(dir, new Map([['../x', bytes('')]]))).rejects.toThrow(
      /unsafe package entry/,
    )
    expect(existsSync(dir)).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    'never writes through a folder of the package that is a link out of it',
    async () => {
      const root = tempDir()
      const dir = join(root, 'doc.gladdoc')
      const outside = join(root, 'outside')
      mkdirSync(outside)
      writeFileSync(join(outside, 'a.png'), 'theirs')
      await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
      symlinkSync(outside, join(dir, 'media'))
      await expect(
        writePackageFolder(
          dir,
          new Map([
            ['mimetype', bytes('m')],
            ['media/a.png', bytes('ours')],
          ]),
          undefined,
          everyFile,
        ),
      ).rejects.toThrow(/link/)
      expect(readFileSync(join(outside, 'a.png'), 'utf-8')).toBe('theirs')
    },
  )

  // the same plan, then write rules as the app's folder save (@gladoffice/platform/package-folder)
  it('writes mimetype first and the manifest last, removals after', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(dir, new Map([['old.txt', bytes('x')]]))
    const r = await writePackageFolder(
      dir,
      new Map([
        ['document.json', bytes('{}')],
        ['body/a.gdt', bytes('a')],
        ['mimetype', bytes('m')],
      ]),
      undefined,
      everyFile,
    )
    expect(r).toEqual({
      written: ['mimetype', 'body/a.gdt', 'document.json'],
      removed: ['old.txt'],
    })
  })

  it('entries where one is a file and a folder at once are refused', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media', bytes('x')],
          ['media/a.png', bytes('y')],
        ]),
      ),
    ).rejects.toThrow(/media/)
    expect(existsSync(join(dir, 'mimetype'))).toBe(false)
  })

  it('a file that replaces a folder holding dot-files is refused, nothing written', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['notes/a.txt', bytes('a')],
      ]),
    )
    writeFileSync(join(dir, 'notes', '.keep'), '')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['notes', bytes('now a file')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/notes/)
    expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
    expect(readFileSync(join(dir, 'notes', 'a.txt'), 'utf-8')).toBe('a')
  })

  it('a file that becomes a folder is refused, nothing written', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['media', bytes('was a file')],
      ]),
    )
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['media/a.png', bytes('a')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/save under another name/)
    expect(readFileSync(join(dir, 'media'), 'utf-8')).toBe('was a file')
    expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
    expect(readdirSync(dir).sort()).toEqual(['media', 'mimetype'])
  })

  it('a folder where a file now goes is refused, nothing written or removed', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['body/x.gdt', bytes('x')],
      ]),
    )
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['body', bytes('now a file')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/body.*save under another name/)
    expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
    expect(readFileSync(join(dir, 'body', 'x.gdt'), 'utf-8')).toBe('x')
  })

  it('a name with a colon, a drive or a UNC prefix is refused before anything is written', async () => {
    for (const name of ['a:b.png', 'C:/x.png', 'C:x.png', '//server/share/x.png', 'media/a:b']) {
      const dir = join(tempDir(), 'doc.gladdoc')
      await expect(
        writePackageFolder(
          dir,
          new Map([
            ['mimetype', bytes('m')],
            [name, bytes('a')],
          ]),
        ),
      ).rejects.toThrow(/unsafe package entry/)
      expect(existsSync(dir)).toBe(false)
    }
  })

  it('entries that differ only in letter case are refused', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media/A.png', bytes('a')],
          ['Media/a.png', bytes('b')],
        ]),
      ),
    ).rejects.toThrow(/letter case/)
    expect(existsSync(join(dir, 'mimetype'))).toBe(false)
  })

  it('a case-only or normalisation-only rename of an existing name is refused', async () => {
    for (const [before, after] of [
      ['Notes.txt', 'notes.txt'],
      // NFKC, then upper and lower case: the long s folds to s
      ['s.txt', 'ſ.txt'],
      ['é.txt', 'é.txt'],
    ]) {
      const dir = join(tempDir(), 'doc.gladdoc')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          [before!, bytes('n')],
        ]),
      )
      await expect(
        writePackageFolder(
          dir,
          new Map([
            ['mimetype', bytes('m\n')],
            [after!, bytes('n')],
          ]),
          undefined,
          everyFile,
        ),
      ).rejects.toThrow(/save under another name/)
      expect(readdirSync(dir).sort()).toEqual([before, 'mimetype'].sort())
      expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
    }
  })

  it('an entry name past 255 bytes a part is refused before anything is written', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          [`media/${'é'.repeat(128)}.png`, bytes('a')],
        ]),
      ),
    ).rejects.toThrow(/unsafe package entry/)
    expect(existsSync(dir)).toBe(false)
  })

  it.skipIf(process.platform === 'win32')(
    'a folder holding a link is never removed, nor the link',
    async () => {
      const root = tempDir()
      const dir = join(root, 'doc.gladdoc')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media/a.png', bytes('a')],
        ]),
      )
      symlinkSync(join(root, 'elsewhere'), join(dir, 'media', 'link'))
      // a link in the folder refuses the save (r15, Folder contents): nothing goes
      await expect(
        writePackageFolder(dir, new Map([['mimetype', bytes('m')]]), undefined, everyFile),
      ).rejects.toThrow(/media\/link is a link.*move it out of the folder/)
      expect(existsSync(join(dir, 'media', 'a.png'))).toBe(true)
      expect(lstatSync(join(dir, 'media', 'link')).isSymbolicLink()).toBe(true)
    },
  )

  it('a save the folder could not be read back from is refused before anything is written', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
    const limits = { maxParts: 3, maxPartBytes: 1024, maxTotalBytes: 8192 }
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['a/b/c.txt', bytes('c')],
        ]),
        limits,
        everyFile,
      ),
    ).rejects.toThrow(/3/)
    expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
  })

  // ownership: only what the previous manifest lists (retro review round 3, corrected)
  it('a file the previous manifest does not list is never removed', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['a.txt', bytes('a')],
      ]),
    )
    writeFileSync(join(dir, 'notes.txt'), 'mine')
    const listsA = listing(() => new Set(['a.txt', 'mimetype']))
    const r = await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]), undefined, listsA)
    expect(r.removed).toEqual(['a.txt'])
    expect(readFileSync(join(dir, 'notes.txt'), 'utf-8')).toBe('mine')
  })

  it('without a previous manifest nothing is removed', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['a.txt', bytes('a')],
      ]),
    )
    // even mimetype is no one's: the save is refused, a.txt stays
    await expect(
      writePackageFolder(dir, new Map([['mimetype', bytes('m')]]), undefined, noPackage),
    ).rejects.toThrow(/mimetype.*save under another name/)
    expect(readFileSync(join(dir, 'a.txt'), 'utf-8')).toBe('a')
  })

  it('a file the previous manifest does not list at an incoming path is refused', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
    writeFileSync(join(dir, 'media.png'), 'mine')
    const onlyMimetype = listing(() => new Set(['mimetype']))
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['media.png', bytes('ours')],
        ]),
        undefined,
        onlyMimetype,
      ),
    ).rejects.toThrow(/media\.png/)
    expect(readFileSync(join(dir, 'media.png'), 'utf-8')).toBe('mine')
    expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
  })

  it('a part past the byte limits, its kept line ends counted, is refused before anything is written', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const limits = { maxParts: 10, maxPartBytes: 1024, maxTotalBytes: 8192 }
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['a.txt', bytes('a\r\n'.repeat(300))],
      ]),
      limits,
    )
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['big.bin', new Uint8Array(1025)],
        ]),
        limits,
        everyFile,
      ),
    ).rejects.toThrow(/1024/)
    // 600 LF lines are 1,200 bytes once given back the CRLF the file had
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['a.txt', bytes('b\n'.repeat(400))],
        ]),
        limits,
        everyFile,
      ),
    ).rejects.toThrow(/1024/)
    expect(readFileSync(join(dir, 'mimetype'), 'utf-8')).toBe('m')
  })

  it('a name of 255 bytes is written: the temporary file name stays short', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const name = `${'a'.repeat(251)}.png`
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        [name, bytes('x')],
      ]),
    )
    expect(readFileSync(join(dir, name), 'utf-8')).toBe('x')
  })

  it('a folder renamed only in letter case is refused', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['Media/a.png', bytes('a')],
      ]),
    )
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media/a.png', bytes('a')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/save under another name/)
    expect(readFileSync(join(dir, 'Media', 'a.png'), 'utf-8')).toBe('a')
  })

  it('folders count toward the parts limit', () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    for (const name of ['a', 'b', 'c']) mkdirSync(join(dir, name), { recursive: true })
    writeFileSync(join(dir, 'mimetype'), 'm')
    expect(() =>
      readPackageFolder(dir, { maxParts: 3, maxPartBytes: 64, maxTotalBytes: 64 }),
    ).toThrow(/3/)
  })

  it('reads a folder only within the ZIP form limits', () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    mkdirSync(dir)
    writeFileSync(join(dir, 'mimetype'), 'm')
    writeFileSync(join(dir, 'backup.bin'), new Uint8Array(4096))
    const limits = { maxParts: 10, maxPartBytes: 1024, maxTotalBytes: 8192 }
    expect(() => readPackageFolder(dir, limits)).toThrow(/1024/)
    writeFileSync(join(dir, 'backup.bin'), new Uint8Array(1000))
    writeFileSync(join(dir, 'more.bin'), new Uint8Array(1000))
    expect(() => readPackageFolder(dir, { ...limits, maxTotalBytes: 1500 })).toThrow(/1500/)
    expect(readPackageFolder(dir, limits).size).toBe(3)
  })

  it('counts files against the limits it is given, not a fixed ceiling', async () => {
    // a .glad holds up to 20,000 parts: a folder `design unpack` wrote must open again
    const dir = join(tempDir(), 'big.glad')
    const many = new Map([['mimetype', bytes(GLAD_MIMETYPE)]])
    for (let i = 0; i < 10_001; i++) many.set(`media/${i}.txt`, bytes(''))
    await writePackageFolder(dir, many, GLAD_LIMITS)
    expect(readPackageFolder(dir, GLAD_LIMITS).size).toBe(10_002)
    expect(() => readPackageFolder(dir, { ...GLAD_LIMITS, maxParts: 10_000 })).toThrow(/10000/)
  }, 60_000)

  it('detects a package folder only by a small regular mimetype file', () => {
    const root = tempDir()
    const doc = join(root, 'a.gladdoc')
    mkdirSync(doc)
    writeFileSync(join(doc, 'mimetype'), GLADDOC_MIMETYPE)
    expect(packageForm(doc, 'gladdoc')).toBe('folder')
    // a large file named mimetype is not read whole to learn it is not one
    writeFileSync(join(doc, 'mimetype'), GLADDOC_MIMETYPE + ' '.repeat(4096))
    expect(packageForm(doc, 'gladdoc')).toBeUndefined()
    const glad = join(root, 'a.glad')
    mkdirSync(glad)
    writeFileSync(join(glad, 'mimetype'), GLAD_MIMETYPE + '\n')
    expect(isGladFolder(glad)).toBe(true)
    writeFileSync(join(glad, 'mimetype'), GLAD_MIMETYPE + 'x'.repeat(4096))
    expect(isGladFolder(glad)).toBe(false)
    if (process.platform === 'win32') return
    // a link named mimetype is not followed
    const real = join(root, 'real-mimetype')
    writeFileSync(real, GLAD_MIMETYPE)
    rmSync(join(glad, 'mimetype'))
    symlinkSync(real, join(glad, 'mimetype'))
    expect(isGladFolder(glad)).toBe(false)
  })
})
