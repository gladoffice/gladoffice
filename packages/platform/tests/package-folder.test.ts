// SPDX-License-Identifier: Apache-2.0
// Package folders: a ZIP package's entries as the files of a folder (docs/spec/gladdoc.md,
// Package folders).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import {
  crlfEntries,
  fsaDirectory,
  openPackageFolder,
  packageMimetype,
  packPackage,
  prepareSaveFolder,
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
  type PackageDirectory,
} from '../src/package-folder'
import type { PackageFormat } from '../src/package-entries'
import type { FolderWork } from '../src/package-formats'
import { SAVE_NOTE } from '../src/folder-writes'
import { diskFault } from '../src/write-guard'
import { reportMessage } from '../src/report-text'
import { fsaHandle } from './fsa-memory'
import { refusing } from './doc-format'

const DOC = 'application/vnd.gladoffice.document+zip'

/** A folder in memory that counts what is written and removed. */
class MemoryDirectory implements PackageDirectory {
  readonly entries = new Map<string, Uint8Array | MemoryDirectory>()
  /** names listed as `other`: a link, or a name the desktop app cannot read as UTF-8 */
  readonly others = new Set<string>()
  writes: string[] = []
  removes: string[] = []
  /** a write that fails, by its name in this folder */
  failing?: (name: string) => boolean
  readonly name: string
  /** every write and remove of the whole tree, in the order they happened */
  readonly ops: string[]
  /** a case- and normalisation-insensitive volume (APFS, NTFS): a name is found in any letter
   * case or Unicode form and keeps its spelling */
  readonly folds: boolean
  readonly prefix: string
  constructor(name = 'root', ops: string[] = [], folds = false, prefix = '') {
    this.name = name
    this.ops = ops
    this.folds = folds
    this.prefix = prefix
  }
  /** the name as this folder holds it */
  private key(name: string) {
    if (!this.folds) return name
    const fold = (text: string) => text.normalize('NFKC').toUpperCase().toLowerCase()
    for (const held of this.entries.keys()) if (fold(held) === fold(name)) return held
    return name
  }
  async list(limit?: number) {
    const listed = [...this.entries].map(([name, value]) => ({
      name,
      kind: this.others.has(name)
        ? ('other' as const)
        : value instanceof MemoryDirectory
          ? ('directory' as const)
          : ('file' as const),
    }))
    if (limit !== undefined && listed.length > limit) throw new Error(`${this.name}: too many`)
    return listed
  }
  /** every file read, by its path */
  readonly reads: string[] = []
  /** a file's size, as a browser's `File` gives it without reading it */
  async size(name: string) {
    const value = this.entries.get(this.key(name))
    if (!(value instanceof Uint8Array)) throw new Error(`no file ${name}`)
    return value.length
  }
  async read(name: string, max?: number) {
    this.reads.push(`${this.prefix}${name}`)
    const value = this.entries.get(this.key(name))
    if (!(value instanceof Uint8Array)) throw new Error(`no file ${name}`)
    if (max !== undefined && value.length > max) throw new Error(`${name} is too large`)
    return value.slice()
  }
  async write(name: string, bytes: Uint8Array) {
    if (this.failing?.(name)) throw new Error(`cannot write ${name}`)
    const key = this.key(name)
    if (this.entries.get(key) instanceof MemoryDirectory) throw new Error(`${name} is a folder`)
    this.writes.push(key)
    this.ops.push(`write ${this.prefix}${name}`)
    this.entries.set(key, bytes.slice())
  }
  /** only when still of `kind`, never recursive: anything else is left */
  async remove(name: string, kind: 'file' | 'directory') {
    const key = this.key(name)
    const value = this.entries.get(key)
    if (value === undefined || this.others.has(key)) return
    if (value instanceof MemoryDirectory !== (kind === 'directory')) return
    if (value instanceof MemoryDirectory && value.entries.size) return
    this.removes.push(key)
    this.ops.push(`remove ${this.prefix}${name}`)
    this.entries.delete(key)
  }
  async directory(name: string, create = false) {
    const key = this.key(name)
    const value = this.entries.get(key)
    if (value instanceof MemoryDirectory) return value
    // what a browser's handle says: a file there, or nothing
    if (!create || value)
      throw new DOMException(`no folder ${name}`, value ? 'TypeMismatchError' : 'NotFoundError')
    const made = new MemoryDirectory(name, this.ops, this.folds, `${this.prefix}${name}/`)
    this.entries.set(key, made)
    return made
  }
  /** every write and remove below this folder, by path */
  log(prefix = ''): { writes: string[]; removes: string[] } {
    // the save's own note comes and goes with it
    const shown = (names: string[]) =>
      names.filter((name) => name !== SAVE_NOTE).map((name) => prefix + name)
    const writes = shown(this.writes)
    const removes = shown(this.removes)
    for (const [name, value] of this.entries)
      if (value instanceof MemoryDirectory) {
        const inner = value.log(`${prefix}${name}/`)
        writes.push(...inner.writes)
        removes.push(...inner.removes)
      }
    return { writes, removes }
  }
  reset() {
    this.writes = []
    this.removes = []
    this.ops.length = 0
    for (const value of this.entries.values()) if (value instanceof MemoryDirectory) value.reset()
  }
}

/** `dir` with `step` run before each change, which it may hold or refuse */
const eachChange = (dir: PackageDirectory, step: () => Promise<void>): PackageDirectory => ({
  name: dir.name,
  list: (limit) => dir.list(limit),
  read: (name, max) => dir.read(name, max),
  size: (name) => dir.size!(name),
  write: async (name, bytes) => (await step(), dir.write(name, bytes)),
  remove: async (name, kind) => (await step(), dir.remove(name, kind)),
  directory: async (name, create) => eachChange(await dir.directory(name, create), step),
})

const MIB = 1024 ** 2
const GLAD = 'application/vnd.gladoffice.design+zip'
/** a medium's name part: 16 hex digits */
const HASH = '0123456789abcdef'

/** `dir`'s listing gives these sizes for its files, as a large file's would, unread */
function sized(dir: MemoryDirectory, sizes: Record<string, number>) {
  const list = dir.list.bind(dir)
  dir.list = async (limit?: number) =>
    (await list(limit)).map((entry) =>
      entry.name in sizes ? { ...entry, size: sizes[entry.name]! } : entry,
    )
}

const files = (entries: Record<string, string>) =>
  new Map(Object.entries(entries).map(([name, text]) => [name, strToU8(text)]))

/** a .gladdoc's entries: its `mimetype`, a manifest naming `parts`, and `entries` */
const doc = (entries: Record<string, string>, parts: object[] = []) =>
  files({ mimetype: DOC, 'document.json': JSON.stringify({ parts }), ...entries })

describe('package folders', () => {
  it('a .gladdoc folder opens and saves only changed files', async () => {
    const dir = new MemoryDirectory()
    const parts = [{ file: 'body.gdt' }, { dir: 'comments' }, { entities: 'styles' }]
    const first = doc(
      {
        'body.gdt': 'a1b2c3d4 Hello\n',
        'comments/0001.gdt': 'c',
        'media/0123456789abcdef.png': 'png',
      },
      parts,
    )
    await writePackageFolder(dir, first)
    const git = await dir.directory('.git', true)
    await git.write('HEAD', strToU8('ref'))
    await dir.write('.gitignore', strToU8('x'))
    dir.reset()

    const opened = await readPackageFolder(dir)
    expect([...opened.keys()].sort()).toEqual([...first.keys()].sort())
    expect(packageMimetype(opened)).toBe(DOC)

    const second = new Map(opened)
    second.set('body.gdt', strToU8('a1b2c3d4 Hello there\n'))
    second.delete('comments/0001.gdt')
    second.set('styles/Heading1.xml', strToU8('<s/>'))
    const result = await writePackageFolder(dir, second)
    expect(result).toMatchObject({
      written: ['body.gdt', 'styles/Heading1.xml'],
      removed: ['comments/0001.gdt', 'comments'],
    })
    // the dot-files and the dot-folder are never touched or read
    expect(dir.entries.has('.git')).toBe(true)
    expect(dir.entries.has('.gitignore')).toBe(true)
    expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual([...second.keys()].sort())
  })

  it('a system file in a folder (Thumbs.db, desktop.ini) is not an entry, and a save never removes it', async () => {
    const dir = new MemoryDirectory()
    const parts = [{ file: 'body.gdt' }]
    await writePackageFolder(dir, doc({ 'body.gdt': 'x\n' }, parts))
    await dir.write('Thumbs.db', strToU8('thumbs'))
    await dir.write('desktop.ini', strToU8('[x]'))
    await dir.write('.DS_Store', strToU8('ds'))
    expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual([
      'body.gdt',
      'document.json',
      'mimetype',
    ])
    const result = await writePackageFolder(dir, doc({ 'body.gdt': 'y\n' }, parts))
    expect(result.removed).toEqual([])
    expect([...dir.entries.keys()].sort()).toEqual(
      ['.DS_Store', 'Thumbs.db', 'body.gdt', 'desktop.ini', 'document.json', 'mimetype'].sort(),
    )
  })

  it('a system file in a subfolder (media/Thumbs.db) does not stop a save', async () => {
    const dir = new MemoryDirectory()
    const parts = [{ file: 'body.gdt' }]
    const media = { 'media/0123456789abcdef.png': 'png' }
    await writePackageFolder(dir, doc({ 'body.gdt': 'x\n', ...media }, parts))
    const folder = await dir.directory('media')
    await folder.write('Thumbs.db', strToU8('thumbs'))
    await folder.write('Icon\r', strToU8(''))
    const result = await writePackageFolder(dir, doc({ 'body.gdt': 'y\n', ...media }, parts))
    expect(result.written).toEqual(['body.gdt'])
    expect(result.removed).toEqual([])
    expect((await dir.directory('media')).entries.has('Thumbs.db')).toBe(true)
  })

  it('an audio project folder save removes the owned sounds it no longer names and keeps every other file', async () => {
    const AUDIO = 'application/vnd.gladoffice.audio+zip'
    const dir = new MemoryDirectory()
    await writePackageFolder(
      dir,
      files({
        mimetype: AUDIO,
        'project.json': '{}',
        'media/0123456789abcdef.wav': 'a',
        'media/fedcba9876543210.flac': 'b',
      }),
    )
    await dir.write('notes.txt', strToU8('mine'))
    const media = await dir.directory('media')
    await media.write('0000000000000000.xyz', strToU8('newer'))
    const result = await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': '{"a":1}', 'media/0123456789abcdef.wav': 'a' }),
    )
    // media/<hash>.<ext> is GladOffice's, of any extension; nothing else in the folder is
    expect(result.removed.sort()).toEqual([
      'media/0000000000000000.xyz',
      'media/fedcba9876543210.flac',
    ])
    expect(dir.entries.has('notes.txt')).toBe(true)
    await media.write('notes.txt', strToU8('mine too'))
    await writePackageFolder(dir, files({ mimetype: AUDIO, 'project.json': '{"a":2}' }))
    expect(media.entries.has('notes.txt')).toBe(true)
  })

  it('a text file given CRLF line ends by a checkout is left as it is, and one that changes keeps them', async () => {
    const dir = new MemoryDirectory()
    const png = strToU8('a\r\nb')
    const first = files({
      mimetype: DOC,
      'document.json': '{\n  "parts": []\n}\n',
      'parts/body.gdt': 'one\ntwo\n',
    })
    // a binary part (a medium, named by its hash, is never compared at all)
    first.set('parts/picture.png', png)
    await writePackageFolder(dir, first)
    // git on Windows (core.autocrlf, or text eol=crlf) wrote the text files with CRLF
    const crlf = (text: string) => strToU8(text.replace(/\n/g, '\r\n'))
    await dir.write('document.json', crlf('{\n  "parts": []\n}\n'))
    await (await dir.directory('parts')).write('body.gdt', crlf('one\ntwo\n'))
    dir.reset()
    // the same package: nothing is written, though the bytes differ in their line ends
    const same = await writePackageFolder(dir, first)
    expect(same).toMatchObject({ written: [], removed: [] })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    // its entries come back as the folder holds them: the checkout's CRLF
    expect(strFromU8(same.entries.get('parts/body.gdt')!)).toBe('one\r\ntwo\r\n')
    // one line changed: that file is written, still CRLF, and nothing else
    const next = new Map(first)
    next.set('parts/body.gdt', strToU8('one\ntwo changed\n'))
    expect(await writePackageFolder(dir, next)).toMatchObject({
      written: ['parts/body.gdt'],
      removed: [],
    })
    expect(strFromU8(await (await dir.directory('parts')).read('body.gdt'))).toBe(
      'one\r\ntwo changed\r\n',
    )
    expect(strFromU8(await dir.read('document.json'))).toBe('{\r\n  "parts": []\r\n}\r\n')
    // an LF file stays LF, and a binary entry is written exactly as given
    const mixed = new Map(next)
    mixed.set('parts/picture.png', strToU8('a\nb'))
    await writePackageFolder(dir, mixed)
    expect(strFromU8(await (await dir.directory('parts')).read('picture.png'))).toBe('a\nb')
    const lf = new MemoryDirectory()
    await writePackageFolder(lf, first)
    await writePackageFolder(lf, next)
    expect(strFromU8(await (await lf.directory('parts')).read('body.gdt'))).toBe(
      'one\ntwo changed\n',
    )
  })

  it('the ZIP form puts mimetype first and stored, and unpacks to the same entries', () => {
    const entries = files({ 'b.txt': 'b', mimetype: DOC, 'a/c.json': '{}' })
    const zip = packPackage(entries)
    // a stored mimetype first: name at 30, its bytes right after
    expect(strFromU8(zip.subarray(30, 38))).toBe('mimetype')
    expect(zip[8]).toBe(0)
    expect(Object.keys(unzipSync(zip))).toEqual(['mimetype', 'a/c.json', 'b.txt'])
    const back = unpackPackage(zip)
    expect([...back.keys()]).toEqual(['mimetype', 'a/c.json', 'b.txt'])
    expect(strFromU8(back.get('b.txt')!)).toBe('b')
    expect(packPackage(back)).toEqual(zip)
  })

  it('a Save As never writes over an audio project folder of a newer version', async () => {
    const AUDIO = 'application/vnd.gladoffice.audio+zip'
    const project = (json: string) =>
      files({ mimetype: AUDIO, 'project.json': json, 'notes/new.txt': 'x' })
    const newer = new MemoryDirectory('session.gladaudio')
    await writePackageFolder(newer, project('{"format":"gladaudio","schema":1,"minor":3}'))
    await expect(prepareSaveFolder(newer, 'session.gladaudio', AUDIO)).rejects.toMatchObject({
      code: 'newer-package',
      params: { name: 'session.gladaudio' },
    })
    // in a parent folder: its subfolder of that name is the same project
    const parent = new MemoryDirectory('Music')
    await writePackageFolder(
      await parent.directory('session.gladaudio', true),
      project('{"format":"gladaudio","schema":1,"minor":3}'),
    )
    await expect(prepareSaveFolder(parent, 'session.gladaudio', AUDIO)).rejects.toMatchObject({
      code: 'newer-package',
    })
    // one of this version is written over as before
    const same = new MemoryDirectory('session.gladaudio')
    await writePackageFolder(same, project('{"format":"gladaudio","schema":1}'))
    expect(await prepareSaveFolder(same, 'session.gladaudio', AUDIO)).toBe(same)
  })

  it('a folder save never writes into a folder that is not a package', async () => {
    const empty = new MemoryDirectory('Report.gladdoc')
    expect(await prepareSaveFolder(empty, 'Report.gladdoc', DOC)).toBe(empty)
    // an empty folder of another name gets the document's own folder
    const elsewhere = new MemoryDirectory('Empty')
    expect((await prepareSaveFolder(elsewhere, 'Report.gladdoc', DOC)).name).toBe('Report.gladdoc')

    const package_ = new MemoryDirectory('Old.gladdoc')
    await package_.write('mimetype', strToU8(DOC))
    expect(await prepareSaveFolder(package_, 'Report.gladdoc', DOC)).toBe(package_)

    const projects = new MemoryDirectory('Projects')
    await projects.write('notes.txt', strToU8('mine'))
    const made = await prepareSaveFolder(projects, 'Report.gladdoc', DOC)
    expect(made.name).toBe('Report.gladdoc')
    expect(projects.entries.get('Report.gladdoc')).toBe(made)
    await writePackageFolder(made, files({ mimetype: DOC }))
    expect(projects.entries.has('notes.txt')).toBe(true)

    // a design package or a folder of other files under that name is refused
    const design = new MemoryDirectory('Design')
    await design.write('mimetype', strToU8('application/vnd.gladoffice.design+zip'))
    await design.write('notes.txt', strToU8('mine'))
    const taken = await design.directory('Report.gladdoc', true)
    await taken.write('notes.txt', strToU8('mine'))
    await expect(prepareSaveFolder(design, 'Report.gladdoc', DOC)).rejects.toThrow(
      /not a GladOffice document folder/,
    )
  })

  it('a folder save asks before writing into an existing package it was not given', async () => {
    const documents = new MemoryDirectory('Documents')
    const report = await documents.directory('Report.gladdoc', true)
    await report.write('mimetype', strToU8(DOC))
    await report.write('content.gdt', strToU8('original'))
    const asked: string[] = []
    const answer = (yes: boolean) => async (name: string) => (asked.push(name), yes)
    // No, or nobody to ask: cancelled, nothing written
    await expect(
      prepareSaveFolder(documents, 'Report.gladdoc', DOC, answer(false)),
    ).rejects.toMatchObject({ name: 'PlatformCancelledError' })
    await expect(prepareSaveFolder(documents, 'Report.gladdoc', DOC)).rejects.toMatchObject({
      name: 'PlatformCancelledError',
    })
    expect(asked).toEqual(['Report.gladdoc'])
    expect(report.writes).toEqual(['mimetype', 'content.gdt'])
    // Yes: that package
    expect(await prepareSaveFolder(documents, 'Report.gladdoc', DOC, answer(true))).toBe(report)
    // never asked for the package folder picked itself, an empty one, or one made now
    asked.length = 0
    expect(await prepareSaveFolder(report, 'Report.gladdoc', DOC, answer(false))).toBe(report)
    await documents.directory('Empty.gladdoc', true)
    await prepareSaveFolder(documents, 'Empty.gladdoc', DOC, answer(false))
    await prepareSaveFolder(documents, 'New.gladdoc', DOC, answer(false))
    expect(asked).toEqual([])
  })

  it('a folder the document no longer uses keeps a subfolder that holds only dot-files', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(
      dir,
      doc({ 'media/a.png': 'a', 'media/archive/x.txt': 'x', 'media/archive/y.txt': 'y' }),
    )
    const archive = await (await dir.directory('media')).directory('archive')
    await archive.write('.keep', strToU8(''))
    await writePackageFolder(dir, doc({}))
    expect([...(await (await dir.directory('media')).directory('archive')).entries.keys()]).toEqual(
      ['.keep'],
    )
    expect([...(await dir.directory('media')).entries.keys()]).toEqual(['archive'])
  })

  it('a folder over the package limits is refused before its files are read', async () => {
    const dir = new MemoryDirectory()
    await dir.write('mimetype', strToU8(DOC))
    await dir.write('big.bin', new Uint8Array(1))
    const read = dir.read.bind(dir)
    const reads: string[] = []
    dir.read = async (name: string) => {
      reads.push(name)
      return read(name)
    }
    const list = dir.list.bind(dir)
    dir.list = async () =>
      (await list()).map((entry) =>
        entry.name === 'big.bin' ? { ...entry, size: 3 * 1024 ** 3 } : entry,
      )
    const refused: Error = await readPackageFolder(dir).then(
      () => expect.fail('opened'),
      (error: Error) => error,
    )
    expect(refused).toMatchObject({ code: 'io-error' })
    // its name in quotes, so a bug report leaves it out (docs/spec/quality.md, Bug reports)
    expect(reportMessage(refused.message, [])).not.toContain('big')
    expect(reads).not.toContain('big.bin')

    const many = new MemoryDirectory()
    await many.write('mimetype', strToU8(DOC))
    for (let at = 0; at < 20_000; at++) many.entries.set(`f${at}`, new Uint8Array())
    await expect(readPackageFolder(many)).rejects.toMatchObject({ code: 'io-error' })

    // empty folders count too: they cost a listing each
    const folders = new MemoryDirectory()
    await folders.write('mimetype', strToU8(DOC))
    for (let at = 0; at < 20_000; at++) folders.entries.set(`d${at}`, new MemoryDirectory())
    await expect(readPackageFolder(folders)).rejects.toMatchObject({ code: 'io-error' })
  })

  it('a folder whose mimetype file is huge is not a package and is never read', async () => {
    const dir = new MemoryDirectory()
    await dir.write('mimetype', strToU8(DOC))
    const reads: string[] = []
    const read = dir.read.bind(dir)
    dir.read = async (name: string) => {
      reads.push(name)
      return read(name)
    }
    const list = dir.list.bind(dir)
    dir.list = async () =>
      (await list()).map((entry) =>
        entry.name === 'mimetype' ? { ...entry, size: 2 * 1024 ** 3 } : entry,
      )
    await expect(openPackageFolder(dir, [DOC])).rejects.toMatchObject({ code: 'not-a-package' })
    await expect(prepareSaveFolder(dir, 'report.gladdoc', DOC)).resolves.toBeDefined()
    expect(reads).toEqual([])
  })

  it('an entry name that leaves the folder or names a dot-file is refused before anything is written', async () => {
    for (const name of [
      '../sibling.txt',
      'media/../../x',
      '/abs',
      'a//b',
      './x',
      '.git/config',
      'media/.keep',
      'a\\b',
      'C:x.png',
      'media/a.png:stream',
      '',
    ]) {
      const dir = new MemoryDirectory()
      await expect(
        writePackageFolder(dir, files({ mimetype: DOC, 'document.gdt': 'x', [name]: 'bad' })),
      ).rejects.toMatchObject({ code: 'io-error' })
      expect(dir.log()).toEqual({ writes: [], removes: [] })
    }
  })

  it('a file that replaces a folder holding dot-files is refused, nothing written', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(
      dir,
      files({ mimetype: DOC, 'document.json': '{}', 'media/cover.png/a.png': 'a' }),
    )
    const cover = await (await dir.directory('media')).directory('cover.png')
    await cover.write('.keep', strToU8('mine'))
    dir.reset()
    await expect(
      writePackageFolder(
        dir,
        files({ mimetype: DOC, 'document.json': '{"new":1}', 'media/cover.png': 'png' }),
      ),
    ).rejects.toMatchObject({ code: 'io-error' })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    expect([
      ...(await (await dir.directory('media')).directory('cover.png')).entries.keys(),
    ]).toContain('.keep')
  })

  it('a folder holding a link or an unreadable name is never removed', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(
      dir,
      doc({ 'media/old/x.png': 'x', 'media/old/link': 'l', 'media/a.png': 'a' }),
    )
    const old = await (await dir.directory('media')).directory('old')
    old.others.add('link')
    dir.reset()
    // a link in the folder refuses the save (r15, Folder contents): nothing goes, the link
    // and its folder stay; a file in its place, or over the link itself, the same
    for (const name of [undefined, 'media/old', 'media/old/link']) {
      await expect(
        writePackageFolder(
          dir,
          name
            ? files({ mimetype: DOC, 'media/a.png': 'b', [name]: 'f' })
            : doc({ 'media/a.png': 'a' }),
        ),
      ).rejects.toMatchObject({ code: 'io-error' })
      expect(dir.log()).toEqual({ writes: [], removes: [] })
    }
    expect([...old.entries.keys()].sort()).toEqual(['link', 'x.png'])
  })

  it('entries where one is a file and a folder at once are refused', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, files({ mimetype: DOC, assets: 'old' }))
    dir.reset()
    await expect(
      writePackageFolder(dir, files({ mimetype: DOC, assets: 'new', 'assets/cover.png': 'png' })),
    ).rejects.toMatchObject({ code: 'io-error' })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    expect(strFromU8(await dir.read('assets'))).toBe('old')
  })

  it('a save the reader could not open again is refused before anything is written', async () => {
    const dir = new MemoryDirectory()
    // 7,000 entries in 14,000 folders: 21,000 entries on disk, over the reader's 20,000
    const many = new Map([['mimetype', strToU8(DOC)]])
    for (let at = 0; at < 7_000; at++) many.set(`d${at}/sub/x`, new Uint8Array())
    await expect(writePackageFolder(dir, many)).rejects.toMatchObject({ code: 'io-error' })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    // a full root with its dot-entries: one more file and its listing is over the limit
    const full = new MemoryDirectory()
    const entries = new Map([['mimetype', strToU8(DOC)]])
    for (let at = 0; at < 19_998; at++) entries.set(`f${at}`, new Uint8Array())
    for (const [name, bytes] of entries) full.entries.set(name, bytes)
    for (let at = 0; at < 65; at++) full.entries.set(`.dot${at}`, new Uint8Array())
    entries.set('one-more', new Uint8Array())
    await expect(writePackageFolder(full, entries)).rejects.toMatchObject({ code: 'io-error' })
    expect(full.log()).toEqual({ writes: [], removes: [] })
  })

  it('a huge file the save replaces is never read', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'media/a.png': 'old' }))
    const media = await dir.directory('media')
    // within the package's 256 MiB a file, so the folder is still its package
    sized(media, { 'a.png': 200 * MIB })
    media.reads.length = 0
    const saved = await writePackageFolder(dir, doc({ 'media/a.png': 'new' }))
    expect(media.reads).toEqual([])
    expect(saved.written).toEqual(['media/a.png'])
    expect(strFromU8(await media.read('a.png'))).toBe('new')
  })

  it('a save reads no medium, kept or replaced: only the text its format asks for', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'media/a.png': 'aaa', 'media/b.png': 'bbb' }))
    await (await dir.directory('media')).write('theirs.png', strToU8('mine'))
    const media = await dir.directory('media')
    media.reads.length = 0
    dir.reads.length = 0
    await writePackageFolder(dir, doc({ 'media/a.png': 'AAAA' }))
    expect(media.reads).toEqual([])
    // the format's manifest, and the text files of the same size compared
    expect(new Set(dir.reads)).toEqual(new Set([SAVE_NOTE, 'mimetype', 'document.json']))
  })

  it('the media a save keeps are held to the limits the package is read again within', async () => {
    // a .gladdoc opens as its ZIP form: 256 MiB a file; a .glad's folder reader: 1 GiB a file
    for (const [entries, size] of [
      [doc({}), 300 * MIB],
      [files({ mimetype: GLAD, kind: 'design' }), 1.1 * 1024 * MIB],
    ] as const) {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, entries)
      // a medium of the package, kept: counted by its listed size, never read; over the
      // limit, the folder is no package its reader opens, and owns nothing
      const media = (await dir.directory('media', true)) as MemoryDirectory
      media.entries.set('0123456789abcdef.bin', strToU8('x'))
      sized(media, { '0123456789abcdef.bin': size })
      dir.reset()
      media.reads.length = 0
      await expect(writePackageFolder(dir, entries)).rejects.toThrow(/Save it under another name/)
      expect(dir.log()).toEqual({ writes: [], removes: [] })
      expect(media.reads).toEqual([])
    }
  })

  it('a kept file the reader would refuse, such as pages/notes.txt, refuses the save', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a' }))
    // a note the document does not list (one below parts/ is the package's, by decision)
    await dir.write('notes.txt', strToU8('mine'))
    dir.reset()
    refusing.add('notes.txt')
    try {
      await expect(writePackageFolder(dir, doc({ 'parts/a.gdt': 'b' }))).rejects.toThrow(
        /Save it under another name/,
      )
    } finally {
      refusing.clear()
    }
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    expect(strFromU8(await dir.read('notes.txt'))).toBe('mine')
  })

  it('a file an interrupted save left is named, with what to do about it', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({}))
    await dir.write('footnotes.txt', strToU8('left'))
    const why = (path: string) =>
      new RegExp(`${path}.*under another name, or move .* out of the folder`)
    const said = (path: string) => ({
      message: expect.stringMatching(why(path)),
      params: { detail: expect.stringMatching(why(path)) },
    })
    await expect(writePackageFolder(dir, doc({ 'footnotes.txt': 'new' }))).rejects.toMatchObject(
      said('footnotes\\.txt'),
    )
    // a leftover the format's reader refuses makes the package own nothing: it is named, not
    // the package's own first file
    const format: PackageFormat = {
      listedEntries: async ({ names }) =>
        names.includes('pages/left.json') ? null : new Set(names),
      refuses: async ({ names }) =>
        names.includes('pages/left.json') ? 'pages/left.json is not in the list' : undefined,
    }
    const pages = (await dir.directory('pages', true)) as MemoryDirectory
    await pages.write('left.json', strToU8('{}'))
    dir.reset()
    await expect(writePackageFolder(dir, doc({}), undefined, format)).rejects.toMatchObject(
      said('pages/left\\.json'),
    )
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  describe('a save the computer went off in', () => {
    // lists only its pages in document.json, and refuses a page not listed or not there, as a
    // design does
    const format: PackageFormat = {
      listedEntries: async ({ names, read }) => {
        if (!names.includes('document.json')) return null
        const listed = strFromU8(await read('document.json')).split(' ')
        return names.some((name) => name.startsWith('pages/') && !listed.includes(name)) ||
          listed.some((name) => !names.includes(name))
          ? null
          : new Set(['mimetype', 'document.json', ...listed])
      },
      refuses: async ({ names, read }) => {
        const listed = strFromU8(await read('document.json')).split(' ')
        const page = names.find((name) => name.startsWith('pages/') && !listed.includes(name))
        return page && `${page} is not in the list`
      },
    }
    const pages = (...names: string[]) =>
      files({
        mimetype: GLAD,
        'document.json': names.map((name) => `pages/${name}.json`).join(' '),
        ...Object.fromEntries(names.map((name) => [`pages/${name}.json`, `{"${name}":1}`])),
      })
    /** a folder with page a, and page b of a save that stopped before the manifest */
    const stopped = async () => {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, pages('a'), undefined, format)
      // off: nothing after page b reaches the disk, neither writes nor the way back
      const inner = (await dir.directory('pages')) as MemoryDirectory
      const { write } = inner
      inner.write = async (name, bytes) => {
        await write.call(inner, name, bytes)
        dir.remove =
          inner.remove =
          dir.write =
            async () => {
              throw new Error('off')
            }
      }
      await expect(writePackageFolder(dir, pages('a', 'b'), undefined, format)).rejects.toThrow()
      for (const folder of [dir, inner] as Partial<MemoryDirectory>[]) {
        delete folder.write
        delete folder.remove
      }
      expect([...inner.entries.keys()]).toEqual(['a.json', 'b.json'])
      later()
      return { dir, inner }
    }
    /** the package's files, and what a save kept beside them of a page nobody had seen */
    const apart = async (dir: PackageDirectory) => {
      const all = [...(await readPackageFolder(dir))]
      const isKept = ([path]: [string, Uint8Array]) => /^unsaved-[0-9a-f]{8}-\w+\.json$/.test(path)
      return {
        own: new Map(all.filter((file) => !isKept(file))),
        kept: all.filter(isKept).map(([, bytes]) => bytes),
      }
    }
    const later = () => {
      const now = Date.now() + 11 * 60_000
      vi.spyOn(Date, 'now').mockReturnValue(now)
    }
    afterEach(() => vi.restoreAllMocks())

    it('is not told from a running one for ten minutes: another save is refused, nothing touched', async () => {
      const { dir } = await stopped()
      vi.restoreAllMocks()
      dir.reset()
      // the refusal says to wait, and after the ten minutes no longer does
      const changed = pages('a', 'b')
      changed.set('pages/b.json', strToU8('{"b":2}'))
      for (const next of [pages('a'), changed])
        await expect(writePackageFolder(dir, next, undefined, format)).rejects.toMatchObject({
          params: { detail: expect.stringMatching(/pages\/b\.json.*wait ten minutes/) },
        })
      expect(dir.ops).toEqual([])
      later()
      await dir.directory('pages').then((inner) => inner.write('b.json', strToU8('mine')))
      await expect(writePackageFolder(dir, changed, undefined, format)).rejects.not.toThrow(/wait/)
    })

    it('writes its note anew while it runs, so a long save is never taken for a stopped one', async () => {
      const dir = new MemoryDirectory()
      let now = Date.now()
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      const inner = (await dir.directory('pages', true)) as MemoryDirectory
      const write = inner.write.bind(inner)
      inner.write = async (name, bytes) => {
        await write(name, bytes)
        now += 4 * 60_000
      }
      await writePackageFolder(dir, pages('a', 'b', 'c', 'd'), undefined, format)
      expect(dir.ops.filter((op) => op === `write ${SAVE_NOTE}`).length).toBe(5)
    })

    it('is run again, also with other contents there or without the new page', async () => {
      const changed = pages('a', 'b')
      changed.set('pages/b.json', strToU8('{"b":2}'))
      for (const next of [pages('a', 'b'), changed, pages('a')]) {
        const { dir } = await stopped()
        await writePackageFolder(dir, next, undefined, format)
        const { own, kept } = await apart(dir)
        expect(own).toEqual(next)
        // page b as the stopped save wrote it, unless it is still there
        const b = pages('b').get('pages/b.json')!
        const now = next.get('pages/b.json')
        expect(kept).toEqual(now && strFromU8(now) === strFromU8(b) ? [] : [b])
        const names = [...dir.entries.keys()].filter((name) => !name.startsWith('unsaved-'))
        expect(names.sort()).toEqual(['document.json', 'mimetype', 'pages'])
      }
    })

    it('at any step, twice even, with a page deleted, changed and new, never blocks a later save', async () => {
      let now = Date.now()
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      const version = (text: string, ...names: string[]) => {
        const all = pages(...names)
        all.set('pages/a.json', strToU8(text))
        return all
      }
      const stopping = async (dir: PackageDirectory, next: Map<string, Uint8Array>, at: number) => {
        let changes = 0
        const off = eachChange(dir, async () => {
          if (changes++ >= at) throw new Error('off')
        })
        await writePackageFolder(off, next, undefined, format).catch(() => {})
        now += 11 * 60_000
        return changes > at
      }
      for (let i = 0, more = true; more; i++)
        for (let j = 0, inner = true; inner; j++)
          for (const last of [version('3', 'a', 'b'), version('3', 'a', 'd')]) {
            const dir = new MemoryDirectory()
            await writePackageFolder(dir, version('0', 'a', 'b'), undefined, format)
            more = await stopping(dir, version('1', 'a', 'c'), i)
            inner = await stopping(dir, version('2', 'a', 'd'), j)
            await writePackageFolder(dir, last, undefined, format).catch((error: Error) => {
              throw new Error(`off at ${i}, then ${j}: ${error.message}`)
            })
            expect((await apart(dir)).own, `off at ${i}, then ${j}`).toEqual(last)
          }
    })

    it('is taken over by one save only: a second that planned with it too is refused, nothing touched', async () => {
      const { dir } = await stopped()
      const other = pages('a', 'b')
      const meanwhile = async () => {
        await writePackageFolder(dir, other, undefined, format)
        dir.reset()
      }
      await expect(
        writePackageFolder(dir, pages('a'), undefined, format, meanwhile),
      ).rejects.toMatchObject({ code: 'changed-on-disk', params: { name: 'root' } })
      expect(dir.ops).toEqual([])
      expect(await readPackageFolder(dir)).toEqual(other)
    })

    it('a save that ends while the folder is read leaves the reader one manifest', async () => {
      const { dir } = await stopped()
      const ending: PackageFormat = {
        ...format,
        listedEntries: async (listing) => {
          const listed = await format.listedEntries(listing)
          if (listed) {
            await dir.write('document.json', pages('a', 'b').get('document.json')!)
            await dir.remove(SAVE_NOTE, 'file')
          }
          return listed
        },
      }
      const work = { format: () => ending } as unknown as FolderWork
      expect(await openPackageFolder(dir, [GLAD], work)).toEqual(pages('a'))
    })

    it('never counts a file as its own that someone changed or put there', async () => {
      const { dir, inner } = await stopped()
      await inner.write('b.json', strToU8('mine'))
      for (const next of [pages('a', 'b'), pages('a')])
        await expect(writePackageFolder(dir, next, undefined, format)).rejects.toThrow(
          /Save it under another name/,
        )
      expect(strFromU8(await inner.read('b.json'))).toBe('mine')
    })

    it('keeps its note through a later save that fails', async () => {
      const { dir } = await stopped()
      dir.failing = (name) => name === 'document.json'
      await expect(writePackageFolder(dir, pages('a', 'b'), undefined, format)).rejects.toThrow()
      delete dir.failing
      expect((await apart(dir)).kept).toEqual([])
      await writePackageFolder(dir, pages('a'), undefined, format)
      expect(await apart(dir)).toEqual({
        own: pages('a'),
        kept: [pages('b').get('pages/b.json')],
      })
    })
  })

  it('two saves at once, stopped at every step of both, never leave a manifest whose new files are missing', async () => {
    const list = async (read: (path: string) => Promise<Uint8Array>) =>
      strFromU8(await read('document.json')).split(' ')
    const format: PackageFormat = {
      listedEntries: async ({ names, read }) => {
        const listed = await list(read)
        return names.some((name) => name.startsWith('pages/') && !listed.includes(name))
          ? null
          : new Set(['mimetype', 'document.json', ...listed])
      },
      refuses: async ({ names, read }) => {
        const listed = await list(read)
        const page = names.find((name) => name.startsWith('pages/') && !listed.includes(name))
        return page && `${page} is not in the list`
      },
    }
    const version = (names: string[], text: string) =>
      files({
        mimetype: GLAD,
        'document.json': names.map((name) => `pages/${name}`).join(' '),
        ...Object.fromEntries(names.map((name) => [`pages/${name}`, text])),
      })
    /** `dir` for one save, which waits before change number `at` until it is let go */
    const held = (dir: MemoryDirectory, at: number) => {
      let changes = 0
      let reached = () => {}
      let go = () => {}
      const there = new Promise<void>((done) => (reached = done))
      const gate = new Promise<void>((done) => (go = done))
      const step = async () => {
        if (changes++ !== at) return
        reached()
        await gate
      }
      return { dir: eachChange(dir, step), there, go, reachedAll: () => changes > at }
    }
    let refused = 0
    for (const [first, second] of [
      [['a', 'b'], ['a']],
      [
        ['a', 'b'],
        ['a', 'c'],
      ],
      [
        ['a', 'b'],
        ['a', 'b'],
      ],
    ])
      for (let i = 0, more = true; more; i++)
        for (let j = 0, inner = true; inner; j++) {
          const dir = new MemoryDirectory()
          await writePackageFolder(dir, version(['a'], 'old'), undefined, format)
          const [one, two] = [held(dir, i), held(dir, j)]
          const saves = [writePackageFolder(one.dir, version(first!, 'one'), undefined, format)]
          const ended = (save: Promise<unknown>) =>
            save.then(
              () => {},
              () => void refused++,
            )
          const a = ended(saves[0]!)
          await Promise.race([one.there, a])
          const b = ended(writePackageFolder(two.dir, version(second!, 'two'), undefined, format))
          await Promise.race([two.there, b])
          one.go()
          await a
          two.go()
          await b
          const pages = (await dir.directory('pages')) as MemoryDirectory
          for (const path of await list((name) => dir.read(name)))
            expect([...pages.entries.keys()], `${first} ${second} ${i} ${j}`).toContain(
              path.slice('pages/'.length),
            )
          inner = two.reachedAll()
          more = one.reachedAll()
        }
    expect(refused).toBeGreaterThan(0)
  })

  it('without its format in the table a save writes over nothing and removes nothing', async () => {
    const glad = (pages: Record<string, string>) =>
      files({ mimetype: GLAD, 'document.json': '{}', ...pages })
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, glad({ 'pages/a.json': '{}' }))
    dir.reset()
    await expect(writePackageFolder(dir, glad({ 'pages/b.json': '{}' }))).rejects.toThrow(
      /Save it under another name/,
    )
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('a file the previous package does not list is never adopted, even with the same bytes', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({}))
    // the user's own file, which the document does not list
    await dir.write('notes.txt', strToU8('mine'))
    dir.reset()
    // the same bytes saved there: refused, so a later save cannot remove the user's copy
    await expect(writePackageFolder(dir, doc({ 'notes.txt': 'mine' }))).rejects.toThrow(
      /Save it under another name/,
    )
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('an unchanged medium is never read, at the same length either: its name is its hash', async () => {
    const dir = new MemoryDirectory()
    const video = `media/${HASH}.mp4`
    await writePackageFolder(dir, doc({ [video]: 'frames', 'parts/a.gdt': 'a' }))
    const media = await dir.directory('media')
    media.reads.length = 0
    dir.reset()
    const saved = await writePackageFolder(dir, doc({ [video]: 'frames', 'parts/a.gdt': 'b' }))
    expect(media.reads).toEqual([])
    expect(saved.written).toEqual(['parts/a.gdt'])
  })

  it('a medium of another size under its name is written again, unread: a damaged one repaired', async () => {
    const dir = new MemoryDirectory()
    const picture = `media/${HASH}.png`
    await writePackageFolder(dir, doc({ [picture]: 'pixels' }))
    const media = await dir.directory('media')
    // the file was cut to nothing
    media.entries.set(`${HASH}.png`, new Uint8Array())
    media.reads.length = 0
    const saved = await writePackageFolder(dir, doc({ [picture]: 'pixels' }))
    expect(saved.written).toEqual([picture])
    expect(media.reads).toEqual([])
    expect(strFromU8(await media.read(`${HASH}.png`))).toBe('pixels')
  })

  it('an unreadable or oversized file beside the package never fails its open, and is not read', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a' }))
    dir.entries.set('backup.bin', strToU8('x'))
    dir.entries.set('locked.bin', strToU8('x'))
    // 3 GiB by its listing: over every package limit
    sized(dir, { 'backup.bin': 3 * 1024 * MIB })
    const read = dir.read.bind(dir)
    dir.read = async (name: string, max?: number) => {
      if (name === 'locked.bin') throw new DOMException('locked', 'NotReadableError')
      return read(name, max)
    }
    dir.reads.length = 0
    const opened = await openPackageFolder(dir, [DOC])
    expect([...opened.keys()].sort()).toEqual(['document.json', 'mimetype', 'parts/a.gdt'])
    expect(dir.reads).not.toContain('backup.bin')
    expect(dir.reads).not.toContain('locked.bin')
    // and a save over it changes the package's own file, leaving both where they are
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'b' }))
    expect(strFromU8(await (await dir.directory('parts')).read('a.gdt'))).toBe('b')
    expect(dir.entries.has('backup.bin') && dir.entries.has('locked.bin')).toBe(true)
    expect(dir.reads).not.toContain('backup.bin')
    expect(dir.reads).not.toContain('locked.bin')
  })

  it('a save never leaves the folder over what its open lists', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a' }))
    const lower = (await dir.directory('notes', true)) as MemoryDirectory
    const visible = (folder: MemoryDirectory): number =>
      [...folder.entries.values()].reduce<number>(
        (n, value) => n + 1 + (value instanceof MemoryDirectory ? visible(value) : 0),
        0,
      )
    // the folder at 20,064 entries: the most an open lists
    const fill = 20_064 - visible(dir)
    for (let i = 0; i < fill; i++) lower.entries.set(`${i}.txt`, strToU8('n'))
    expect(visible(dir)).toBe(20_064)
    await openPackageFolder(dir, [DOC])
    // one more part would leave 20,065: refused, nothing written, and it still opens
    dir.reset()
    await expect(
      writePackageFolder(dir, doc({ 'parts/a.gdt': 'a', 'parts/b.gdt': 'b' })),
    ).rejects.toMatchObject({ code: 'io-error' })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    await openPackageFolder(dir, [DOC])
  })

  it('a name that reads as a path separator refuses open and save, nothing removed', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/word/extra.gdt': 'a' }))
    // U+FF0F reads as `/`: `parts/word／extra.gdt` folds to the same path as the part
    ;((await dir.directory('parts')) as MemoryDirectory).entries.set(
      'word／extra.gdt',
      strToU8('b'),
    )
    dir.reset()
    await expect(openPackageFolder(dir, [DOC])).rejects.toThrow(/reads as a path separator/)
    await expect(writePackageFolder(dir, doc({}))).rejects.toThrow(/reads as a path separator/)
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('a name that starts with U+FEFF refuses open and save: a ZIP reader drops the mark', async () => {
    const dir = new MemoryDirectory()
    const marked = `${String.fromCharCode(0xfeff)}body.gdt`
    await expect(writePackageFolder(dir, doc({ [`parts/${marked}`]: 'x' }))).rejects.toThrow(
      /starts with an invisible mark/,
    )
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    await writePackageFolder(dir, doc({ 'parts/body.gdt': 'a' }))
    ;((await dir.directory('parts')) as MemoryDirectory).entries.set(marked, strToU8('b'))
    await expect(openPackageFolder(dir, [DOC])).rejects.toThrow(/starts with an invisible mark/)
  })

  it('a save whose own name reads as a path separator is refused, nothing written', async () => {
    const dir = new MemoryDirectory()
    await expect(
      writePackageFolder(dir, doc({ 'parts/customXml/invoice／2026.bin': 'x' })),
    ).rejects.toThrow(/reads as a path separator/)
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('a link, a special file or an unreadable name anywhere in the folder refuses open and save', async () => {
    // a link beside the package, one where a save writes, and one in a folder a save empties
    for (const [at, name] of [
      ['', 'notes／old'],
      ['parts', 'COVER.gdt'],
      ['parts/old', 'A.GDT'],
    ] as const) {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a', 'parts/old/a.gdt': 'o' }))
      let folder = dir
      for (const part of at ? at.split('/') : [])
        folder = (await folder.directory(part)) as MemoryDirectory
      folder.others.add(name)
      folder.entries.set(name, strToU8('link'))
      dir.reset()
      await expect(openPackageFolder(dir, [DOC])).rejects.toThrow(
        /is a link, a special file or has a name GladOffice can't read\. Move it out/,
      )
      await expect(
        writePackageFolder(dir, doc({ 'parts/a.gdt': 'a', 'parts/cover.gdt': 'c' })),
      ).rejects.toThrow(/Move it out of the folder/)
      expect(dir.log()).toEqual({ writes: [], removes: [] })
    }
  })

  it('case twins anywhere in the folder refuse its open and save, before anything is read', async () => {
    for (const nested of [false, true]) {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a' }))
      const notes = (await dir.directory('notes', true)) as MemoryDirectory
      if (nested) {
        // Notes/ and notes/ themselves fold alike, wherever their files are
        ;((await dir.directory('Notes', true)) as MemoryDirectory).entries.set(
          'one.txt',
          strToU8('1'),
        )
      } else {
        notes.entries.set('README.md', strToU8('one'))
        notes.entries.set('readme.md', strToU8('two'))
      }
      dir.reset()
      dir.reads.length = 0
      await expect(openPackageFolder(dir, [DOC])).rejects.toThrow(
        /differ only in letter case: .+ and .+\. Rename one/,
      )
      expect(dir.reads.filter((name) => name !== 'mimetype')).toEqual([])
      await expect(writePackageFolder(dir, doc({ 'parts/a.gdt': 'b' }))).rejects.toThrow(
        /differ only in letter case/,
      )
      expect(dir.log()).toEqual({ writes: [], removes: [] })
    }
  })

  it('a folder opens as the entries its package owns: a note beside it is left out, and kept', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a' }))
    await dir.write('notes.txt', strToU8('Summary\n=======\n'))
    const opened = await openPackageFolder(dir, [DOC])
    expect(opened.has('notes.txt')).toBe(false)
    expect(opened.has('parts/a.gdt')).toBe(true)
    // the unchanged save of what opened: nothing in the way, the note stays
    dir.reset()
    expect(await writePackageFolder(dir, opened)).toMatchObject({ written: [], removed: [] })
    expect(strFromU8(await dir.read('notes.txt'))).toBe('Summary\n=======\n')
    expect((await openPackageFolder(dir, [DOC])).has('notes.txt')).toBe(false)
  })

  it('a package over its reader limits by the listed sizes owns nothing, its media unread', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({}))
    // three media of 200 MiB by their sizes: over a .gladdoc's 512 MiB in all
    const media = (await dir.directory('media', true)) as MemoryDirectory
    for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) media.entries.set(name, strToU8('x'))
    sized(media, { 'a.jpg': 200 * MIB, 'b.jpg': 200 * MIB, 'c.jpg': 200 * MIB })
    dir.reset()
    dir.reads.length = 0
    media.reads.length = 0
    await expect(writePackageFolder(dir, doc({}))).rejects.toThrow(/Save it under another name/)
    expect(media.reads).toEqual([])
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('a manifest its reader refuses owns nothing', async () => {
    for (const manifest of ['[]', '{}', '{"parts":{}}']) {
      const dir = new MemoryDirectory()
      await dir.write('mimetype', strToU8(DOC))
      await dir.write('document.json', strToU8(manifest))
      await (await dir.directory('media', true)).write('family.jpg', strToU8('photo'))
      dir.reset()
      // the old manifest is no package's: nothing is owned, writing over it is refused
      await expect(writePackageFolder(dir, doc({}))).rejects.toThrow(/Save it under another name/)
      expect(dir.log()).toEqual({ writes: [], removes: [] })
      expect(strFromU8(await (await dir.directory('media')).read('family.jpg'))).toBe('photo')
    }
  })

  it('names a case-folding volume takes for one are one', async () => {
    for (const [before, after] of [
      ['ſtyles/normal.xml', 'styles/normal.xml'],
      ['media/Key.png', 'media/key.png'],
    ]) {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, doc({}))
      const [folder, name] = before!.split('/')
      await (await dir.directory(folder!, true)).write(name!, strToU8('mine'))
      dir.reset()
      await expect(writePackageFolder(dir, doc({ [after!]: 'x' }))).rejects.toThrow(
        /Save it under another name/,
      )
      expect(dir.log()).toEqual({ writes: [], removes: [] })
    }
  })

  it('a removal the browser refuses fails the save', async () => {
    const root = fsaHandle('Report.gladdoc')
    const dir = fsaDirectory(root)
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a', 'parts/old.gdt': 'o' }))
    const parts = await root.getDirectoryHandle('parts')
    const open = parts.getFileHandle.bind(parts)
    // permission withdrawn after the writes: the old part cannot be looked at
    let written = false
    parts.getFileHandle = async (name, options) => {
      written ||= !!options?.create
      if (written && name === 'old.gdt' && !options?.create)
        throw new DOMException('withdrawn', 'NotAllowedError')
      return open(name, options)
    }
    await expect(writePackageFolder(dir, doc({ 'parts/a.gdt': 'b' }))).rejects.toThrow(/withdrawn/)
  })

  it('a folder that gained an entry after the listing is left, not removed', async () => {
    const dir = new MemoryDirectory()
    const parts = [{ file: 'a.gdt' }]
    await writePackageFolder(dir, doc({ 'a.gdt': 'a', 'media/old/x.png': 'x' }, parts))
    const old = await (await dir.directory('media')).directory('old')
    // a sync client adds a file while the save writes
    dir.failing = () => {
      old.entries.set('.keep', strToU8('theirs'))
      return false
    }
    await writePackageFolder(dir, doc({ 'a.gdt': 'b' }, parts))
    expect([...old.entries.keys()]).toEqual(['.keep'])
    expect((await dir.directory('media')).entries.has('old')).toBe(true)
  })

  it('a folder without a manifest of this package keeps every file', async () => {
    for (const before of [
      files({ mimetype: DOC, 'media/a.png': 'a' }),
      files({
        mimetype: 'application/vnd.gladoffice.design+zip',
        'document.json': '{}',
        'media/a.png': 'a',
      }),
      files({ mimetype: DOC, 'document.json': 'not json', 'media/a.png': 'a' }),
    ]) {
      const dir = new MemoryDirectory()
      for (const [path, bytes] of before)
        if (path.includes('/')) await (await dir.directory('media', true)).write('a.png', bytes)
        else await dir.write(path, bytes)
      const old = new Map([...before].filter(([path]) => !path.includes('/')))
      dir.reset()
      // without a manifest the new document.json is new: saved; over another's, refused
      await writePackageFolder(dir, doc({ 'media/b.png': 'b' })).catch(() => undefined)
      // nothing is owned: nothing is removed, and no file is written over
      expect(dir.log().removes).toEqual([])
      expect(strFromU8(await (await dir.directory('media')).read('a.png'))).toBe('a')
      for (const [path, bytes] of old) expect(await dir.read(path)).toEqual(bytes)
    }
  })

  it('copies a save cut short left are gone after the next save, but not while it may still run', async () => {
    const dir = new MemoryDirectory()
    const saved = doc({ 'parts/x.gdt': 'x' }, [{ file: 'parts/x.gdt' }])
    await writePackageFolder(dir, saved)
    const parts = await dir.directory('parts')
    const names = ['.gladoffice-save-7', '.gladoffice-save-mine']
    for (const name of names) await parts.write(name, strToU8('half'))
    const notes = await dir.directory('notes', true)
    await notes.write(names[0]!, strToU8('mine'))
    const there = () => names.filter((name) => parts['entries'].has(name))
    await dir.write(SAVE_NOTE, strToU8(`${Date.now()}\n`))
    await writePackageFolder(dir, saved)
    expect(there()).toEqual(names)
    await dir.write(SAVE_NOTE, strToU8('0\n'))
    await writePackageFolder(dir, saved)
    expect(there()).toEqual(['.gladoffice-save-mine'])
    expect(strFromU8(await notes.read(names[0]!))).toBe('mine')
  })

  it('a file the previous manifest does not list is kept, and never written over', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'body.gdt': 'a' }, [{ file: 'body.gdt' }]))
    await dir.write('notes.txt', strToU8('mine'))
    dir.reset()
    // the next document has no body.gdt: the listed file goes, the note stays
    await writePackageFolder(dir, doc({ 'parts/x.gdt': 'x' }))
    // the manifest's copy, written beside it first, then the file it no longer lists
    expect(dir.log().removes).toEqual(['.gladoffice-save-0', 'body.gdt'])
    expect(strFromU8(await dir.read('notes.txt'))).toBe('mine')
    // an entry over the note: refused before anything is written
    dir.reset()
    await expect(writePackageFolder(dir, doc({ 'notes.txt': 'theirs' }))).rejects.toThrow(
      /Save it under another name/,
    )
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('entries that differ only in letter case are refused', async () => {
    for (const set of [
      { 'media/a.png': 'a', 'media/A.png': 'b' },
      { 'media/a.png': 'a', 'Media/b.png': 'b' },
    ]) {
      const dir = new MemoryDirectory()
      await expect(writePackageFolder(dir, files({ mimetype: DOC, ...set }))).rejects.toMatchObject(
        { code: 'io-error' },
      )
      expect(dir.log()).toEqual({ writes: [], removes: [] })
    }
  })

  it('a change of letter case or Unicode form of an existing name is refused', async () => {
    const composed = 'media/é.png'
    const decomposed = 'media/é.png'
    for (const folds of [true, false])
      for (const [before, after] of [
        ['media/Cover.png', 'media/cover.png'],
        [composed, decomposed],
        ['parts/Text/a.gdt', 'parts/text/a.gdt'],
      ] as const) {
        const dir = new MemoryDirectory('root', [], folds)
        await writePackageFolder(dir, doc({ [before]: 'x' }))
        dir.reset()
        await expect(writePackageFolder(dir, doc({ [after]: 'x' }))).rejects.toThrow(
          /Save it under another name/,
        )
        expect(dir.log()).toEqual({ writes: [], removes: [] })
        expect(strFromU8((await readPackageFolder(dir)).get(before)!)).toBe('x')
      }
  })

  it('a file that becomes a folder, or a folder that becomes a file, is refused', async () => {
    const turns: [Record<string, string>, Record<string, string>][] = [
      [{ 'media/assets': 'old' }, { 'media/assets/a.png': 'a' }],
      [{ 'media/assets/a.png': 'a' }, { 'media/assets': 'new' }],
    ]
    for (const [before, after] of turns) {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, doc(before))
      dir.reset()
      await expect(writePackageFolder(dir, doc(after))).rejects.toThrow(
        /Save it under another name/,
      )
      expect(dir.log()).toEqual({ writes: [], removes: [] })
      expect([...(await readPackageFolder(dir)).keys()]).toContain(Object.keys(before)[0])
    }
  })

  it('a CRLF entry over the limit is refused before it is made', async () => {
    const dir = new MemoryDirectory()
    // a 1 GiB text whose 64 LFs would make it 64 bytes over the limit once CRLF
    const big = new Uint8Array(1024 ** 3 - 32)
    for (let at = 0; at < 64; at++) big[at * 1000] = 10
    const entries = doc({})
    entries.set('parts/big.gdt', big)
    await expect(
      writePackageFolder(dir, entries, new Set(['parts/big.gdt'])),
    ).rejects.toMatchObject({ code: 'io-error' })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
  })

  it('save as never writes into a folder that differs only in letter case', async () => {
    const projects = new MemoryDirectory('Projects', [], true)
    const theirs = await projects.directory('report.gladdoc', true)
    await theirs.write('notes.txt', strToU8('mine'))
    await expect(prepareSaveFolder(projects, 'Report.gladdoc', DOC)).rejects.toThrow(
      /not a GladOffice document folder/,
    )
    expect([...theirs.entries.keys()]).toEqual(['notes.txt'])
  })

  it('save as picks the folder spelled exactly', async () => {
    // a case-sensitive volume holding two packages that differ only in letter case
    const projects = new MemoryDirectory('Projects')
    const lower = await projects.directory('report.gladdoc', true)
    await writePackageFolder(lower, doc({ 'parts/a.gdt': 'lower' }))
    const upper = await projects.directory('Report.gladdoc', true)
    await writePackageFolder(upper, doc({ 'parts/a.gdt': 'upper' }))
    const yes = async () => true
    expect(await prepareSaveFolder(projects, 'Report.gladdoc', DOC, yes)).toBe(upper)
    expect(await prepareSaveFolder(projects, 'report.gladdoc', DOC, yes)).toBe(lower)
    // several folded matches and none exact: refused
    await expect(prepareSaveFolder(projects, 'REPORT.gladdoc', DOC)).rejects.toThrow(
      /not a GladOffice document folder/,
    )
    // a folder a sync client filled while it was made is listed again and refused
    const synced = new MemoryDirectory('Synced')
    const directory = synced.directory.bind(synced)
    synced.directory = async (name: string, create?: boolean) => {
      const made = await directory(name, create)
      await made.write('notes.txt', strToU8('theirs'))
      return made
    }
    await expect(prepareSaveFolder(synced, 'Report.gladdoc', DOC)).rejects.toThrow(
      /not a GladOffice document folder/,
    )
  })

  it('the manifest is written after every file and before any removal', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'old.gdt': 'o' }, [{ file: 'old.gdt' }]))
    dir.reset()
    await writePackageFolder(
      dir,
      doc({ 'media/z/deep.png': 'p', 'a.gdt': 'a' }, [{ file: 'a.gdt' }]),
    )
    // the manifest replaces one: a copy beside it first, gone just before it is written
    expect(dir.ops).toEqual([
      `write ${SAVE_NOTE}`,
      'write a.gdt',
      'write media/z/deep.png',
      'write .gladoffice-save-0',
      'remove .gladoffice-save-0',
      'write document.json',
      'remove old.gdt',
      `remove ${SAVE_NOTE}`,
    ])
  })

  it('a failed write removes nothing', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/a.gdt': 'a', 'parts/old.gdt': 'o' }))
    ;(await dir.directory('parts')).failing = (name) => name === 'b.gdt'
    dir.reset()
    await expect(
      writePackageFolder(dir, doc({ 'parts/a.gdt': 'a', 'parts/b.gdt': 'b' })),
    ).rejects.toThrow(/cannot write b.gdt/)
    expect(dir.log().removes).toEqual([])
    expect(strFromU8(await (await dir.directory('parts')).read('old.gdt'))).toBe('o')
  })

  it('a save the disk cannot hold leaves the folder as it was', async () => {
    const dir = new MemoryDirectory()
    const owned = [{ file: 'a.gdt' }, { file: 'z.gdt' }]
    const before = doc({ 'a.gdt': 'a', 'z.gdt': 'z' }, owned)
    await writePackageFolder(dir, before)
    // room for two more files, then the disk is full
    let room = 2
    dir.failing = () => room-- <= 0
    await expect(
      writePackageFolder(
        dir,
        doc({ 'a.gdt': 'A', 'new.gdt': 'n', 'z.gdt': 'Z' }, [...owned, { file: 'new.gdt' }]),
      ),
    ).rejects.toThrow(/cannot write/)
    expect([...dir.entries.keys()].sort()).toEqual(['a.gdt', 'document.json', 'mimetype', 'z.gdt'])
    expect(await readPackageFolder(dir)).toEqual(before)
  })

  it('a save that meets a file in use leaves the folder as it was, and goes through once it is free', async () => {
    const dir = new MemoryDirectory()
    const owned = [{ file: 'a.gdt' }, { file: 'z.gdt' }]
    const before = doc({ 'a.gdt': 'a', 'z.gdt': 'z' }, owned)
    await writePackageFolder(dir, before)
    const parts = [...owned, { file: 'parts/new.gdt' }]
    const next = (text: string) => doc({ 'a.gdt': 'A', 'parts/new.gdt': text, 'z.gdt': 'Z' }, parts)
    // a.gdt is replaced by then, and parts/new.gdt written
    for (const name of ['z.gdt', 'document.json']) {
      dir.failing = (written) => written === name
      await expect(writePackageFolder(dir, next('n'))).rejects.toThrow(`cannot write ${name}`)
      expect(await readPackageFolder(dir)).toEqual(before)
      expect(dir.entries.has('parts')).toBe(false)
    }
    delete dir.failing
    // edited meanwhile
    await writePackageFolder(dir, next('n, edited'))
    expect(await readPackageFolder(dir)).toEqual(next('n, edited'))
  })

  it('a file that cannot be removed leaves the folder as it was, and the save goes through later', async () => {
    const dir = new MemoryDirectory()
    const all = [{ file: 'a.gdt' }, { file: 'pages/p.gdt' }, { file: 'pages/q.gdt' }]
    const before = doc({ 'a.gdt': 'a', 'pages/p.gdt': 'p', 'pages/q.gdt': 'q' }, all)
    await writePackageFolder(dir, before)
    const pages = (await dir.directory('pages')) as MemoryDirectory
    const remove = pages.remove.bind(pages)
    pages.remove = async (name, kind) => {
      if (name === 'q.gdt') throw new Error(`cannot remove ${name}`)
      await remove(name, kind)
    }
    const next = doc({ 'a.gdt': 'A', 'new.gdt': 'n' }, [all[0]!, { file: 'new.gdt' }])
    await expect(writePackageFolder(dir, next)).rejects.toThrow('cannot remove q.gdt')
    expect(await readPackageFolder(dir)).toEqual(before)
    pages.remove = remove
    await writePackageFolder(dir, next)
    expect(await readPackageFolder(dir)).toEqual(next)
  })

  it('a stopped save that cannot be undone keeps its new files, which the old ones may name', async () => {
    const dir = new MemoryDirectory()
    const owned = [{ file: 'a.gdt' }, { file: 'z.gdt' }]
    await writePackageFolder(dir, doc({ 'a.gdt': 'a', 'z.gdt': 'z' }, owned))
    // the grant is withdrawn once a.gdt is replaced
    const write = dir.write.bind(dir)
    let replaced = false
    dir.write = async (name, bytes) => {
      if (replaced) throw new Error(`cannot write ${name}`)
      await write(name, bytes)
      replaced = name === 'a.gdt'
    }
    const next = doc({ 'a.gdt': 'A', 'new.gdt': 'n', 'z.gdt': 'Z' }, owned)
    await expect(writePackageFolder(dir, next)).rejects.toThrow('cannot write z.gdt')
    expect(strFromU8(await dir.read('a.gdt'))).toBe('A')
    expect(strFromU8(await dir.read('new.gdt'))).toBe('n')
  })

  it('a full disk that also stops the way back is said as a folder that may hold both versions', async () => {
    const dir = new MemoryDirectory()
    const owned = [{ file: 'a.gdt' }, { file: 'z.gdt' }]
    await writePackageFolder(dir, doc({ 'a.gdt': 'a', 'z.gdt': 'z' }, owned))
    const write = dir.write.bind(dir)
    let full = false
    dir.write = async (name, bytes) => {
      if (full) throw new DOMException('no room', 'QuotaExceededError')
      await write(name, bytes)
      full = name === 'a.gdt'
    }
    const failed = await writePackageFolder(dir, doc({ 'a.gdt': 'A', 'z.gdt': 'Z' }, owned)).then(
      () => undefined,
      (error: unknown) => error,
    )
    const said = diskFault('Report.gladdoc', failed) as Error
    expect(said.message).toMatch(/^no room \("a\.gdt" could not be put back/)
  })

  it('a file named by the hash of its bytes that holds them already counts as written; any other is refused', async () => {
    const picture = `media/${HASH}.png`
    const fragment = `raw/${HASH}.xml`
    const next = doc({ [picture]: 'pixels', [fragment]: '<a/>' })
    // the manifest there is the one from before the save: it names neither
    const before: PackageFormat = {
      listedEntries: async () => new Set(['mimetype', 'document.json']),
      refuses: async () => undefined,
    }
    const save = (dir: MemoryDirectory) => writePackageFolder(dir, next, undefined, before)
    const stopped = async (left: Record<string, string>) => {
      const dir = new MemoryDirectory()
      await writePackageFolder(dir, doc({}))
      // a crash or a closed tab: what the save had written, and the manifest from before it
      for (const [path, text] of Object.entries(left)) {
        const [folder, name] = path.split('/') as [string, string]
        await (await dir.directory(folder, true)).write(name, strToU8(text))
      }
      dir.reset()
      return dir
    }
    const dir = await stopped({ [picture]: 'pixels', [fragment]: '<a/>' })
    expect((await save(dir)).written).toEqual([])
    expect(await readPackageFolder(dir)).toEqual(next)
    // a browser makes a file empty before its bytes land
    const cut = await stopped({ [picture]: '', [fragment]: '' })
    expect((await save(cut)).written).toEqual([picture, fragment])
    expect(await readPackageFolder(cut)).toEqual(next)
    // other bytes, at the same size too, are someone's: kept, the save refused
    for (const left of [
      { [picture]: 'PIXELS' },
      { [picture]: 'more pixels' },
      { [fragment]: '<b/>' },
    ]) {
      const theirs = await stopped(left)
      await expect(save(theirs)).rejects.toThrow(/Save it under another name/)
      expect(theirs.log()).toEqual({ writes: [], removes: [] })
    }
  })

  it('a new file a browser made empty before the disk filled goes with the failed save', async () => {
    const dir = new MemoryDirectory()
    const before = doc({ 'a.gdt': 'a' }, [{ file: 'a.gdt' }])
    await writePackageFolder(dir, before)
    const parts = await dir.directory('parts', true)
    // getFileHandle(create) makes the file, then the write fails
    parts.write = async (name) => {
      parts.entries.set(name, new Uint8Array())
      throw new Error(`cannot write ${name}`)
    }
    await expect(
      writePackageFolder(dir, doc({ 'a.gdt': 'a', 'parts/new.gdt': 'n' }, [{ file: 'a.gdt' }])),
    ).rejects.toThrow(/cannot write/)
    expect(parts.entries.size).toBe(0)
  })

  it('an entry that changed kind after the listing is left', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'media/old/x.png': 'x', 'media/y.png': 'y' }))
    const media = await dir.directory('media')
    // a sync client swaps them while the save writes: y.png becomes a folder, old a file
    media.failing = () => {
      media.entries.set('y.png', new MemoryDirectory('y.png'))
      media.entries.set('old', strToU8('theirs'))
      return false
    }
    await writePackageFolder(dir, doc({ 'media/z.png': 'z' }))
    expect(media.entries.get('y.png')).toBeInstanceOf(MemoryDirectory)
    expect(strFromU8(media.entries.get('old') as Uint8Array)).toBe('theirs')
  })

  it('a shorter text file keeps the CRLF line ends it was opened with', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, doc({ 'parts/body.gdt': 'one\r\ntwo\r\n' }))
    const read = await readPackageFolder(dir)
    const saved = await writePackageFolder(dir, doc({ 'parts/body.gdt': 'x\n' }), crlfEntries(read))
    expect(strFromU8(saved.entries.get('parts/body.gdt')!)).toBe('x\r\n')
    expect(strFromU8(await (await dir.directory('parts')).read('body.gdt'))).toBe('x\r\n')
  })

  it('a save as into a folder of many files lists it without the package limit', async () => {
    const projects = new MemoryDirectory('Projects')
    for (let at = 0; at < 20_100; at++) projects.entries.set(`f${at}.txt`, new Uint8Array())
    const made = await prepareSaveFolder(projects, 'Report.gladdoc', DOC)
    expect(made.name).toBe('Report.gladdoc')
  })

  it('reads and writes through a File System Access directory handle', async () => {
    const root = fsaHandle('Report.gladdoc')
    const dir = fsaDirectory(root)
    const raw = 'raw/0123456789abcdef.xml'
    await writePackageFolder(dir, doc({ [raw]: '<x/>' }))
    expect([...(await readPackageFolder(dir)).keys()]).toEqual(['mimetype', 'document.json', raw])
    await writePackageFolder(dir, doc({}))
    expect([...(await readPackageFolder(dir)).keys()]).toEqual(['mimetype', 'document.json'])
  })
})

describe('the .glad folder form (docs/spec/editors/design.md, The folder form)', () => {
  const GLAD = 'application/vnd.gladoffice.design+zip'
  const files = () =>
    new Map<string, Uint8Array>([
      ['pages/p1.json', strToU8('{\n  "id": "p1",\n  "elements": []\n}\n')],
      ['media/2222222222222222.png', new Uint8Array([2])],
      ['document.json', strToU8('{\n  "schema": 6,\n  "pages": [\n    "p1"\n  ]\n}\n')],
      ['kind', strToU8('deck')],
      ['mimetype', strToU8(GLAD)],
    ])

  it('a .glad keeps kind second and stored, so the shell reads it without unzipping', () => {
    const order: { name: string; stored: boolean }[] = []
    unzipSync(packPackage(files()), {
      filter(file) {
        order.push({ name: file.name, stored: file.compression === 0 })
        return false
      },
    })
    expect(order).toEqual([
      { name: 'mimetype', stored: true },
      { name: 'kind', stored: true },
      { name: 'document.json', stored: false },
      { name: 'media/2222222222222222.png', stored: true },
      { name: 'pages/p1.json', stored: false },
    ])
  })

  it('a folder written from a package zips back to the same bytes', async () => {
    const zip = packPackage(files())
    const dir = new MemoryDirectory('deck.glad')
    await writePackageFolder(dir, unpackPackage(zip))
    expect(packPackage(await readPackageFolder(dir))).toEqual(zip)
  })

  it('the ZIP form of entries read from git keeps no final newline in mimetype', () => {
    // a version's files as git holds them: a checkout's `mimetype` with its newline
    const entries = files()
    entries.set('mimetype', strToU8(`${GLAD}\n`))
    expect(strFromU8(unpackPackage(packPackage(entries)).get('mimetype')!)).toBe(GLAD)
  })

  it('a final newline in a folder mimetype file is not part of the entry', async () => {
    const dir = new MemoryDirectory('deck.glad')
    await writePackageFolder(dir, files())
    await dir.write('mimetype', strToU8(`${GLAD}\r\n`))
    expect(strFromU8((await readPackageFolder(dir)).get('mimetype')!)).toBe(GLAD)
  })
})
