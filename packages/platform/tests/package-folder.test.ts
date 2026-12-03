// SPDX-License-Identifier: Apache-2.0
// Package folders: a ZIP package's entries as the files of a folder (docs/spec/gladdoc.md,
// Package folders).
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import {
  fsaDirectory,
  packageMimetype,
  packPackage,
  prepareSaveFolder,
  readPackageFolder,
  unpackPackage,
  writePackageFolder,
  type PackageDirectory,
} from '../src/package-folder'
import { fsaHandle } from './fsa-memory'

const DOC = 'application/vnd.gladoffice.document+zip'

/** A folder in memory that counts what is written and removed. */
class MemoryDirectory implements PackageDirectory {
  readonly entries = new Map<string, Uint8Array | MemoryDirectory>()
  writes: string[] = []
  removes: string[] = []
  readonly name: string
  constructor(name = 'root') {
    this.name = name
  }
  async list() {
    return [...this.entries].map(([name, value]) => ({
      name,
      kind: value instanceof MemoryDirectory ? ('directory' as const) : ('file' as const),
    }))
  }
  async read(name: string) {
    const value = this.entries.get(name)
    if (!(value instanceof Uint8Array)) throw new Error(`no file ${name}`)
    return value.slice()
  }
  async size(name: string) {
    return (await this.read(name)).length
  }
  async write(name: string, bytes: Uint8Array) {
    this.writes.push(name)
    this.entries.set(name, bytes.slice())
  }
  async remove(name: string) {
    this.removes.push(name)
    this.entries.delete(name)
  }
  async directory(name: string, create = false) {
    const value = this.entries.get(name)
    if (value instanceof MemoryDirectory) return value
    if (!create || value) throw new Error(`no folder ${name}`)
    const made = new MemoryDirectory(name)
    this.entries.set(name, made)
    return made
  }
  /** every write and remove below this folder, by path */
  log(prefix = ''): { writes: string[]; removes: string[] } {
    const writes = this.writes.map((name) => prefix + name)
    const removes = this.removes.map((name) => prefix + name)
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
    for (const value of this.entries.values()) if (value instanceof MemoryDirectory) value.reset()
  }
}

const files = (entries: Record<string, string>) =>
  new Map(Object.entries(entries).map(([name, text]) => [name, strToU8(text)]))

describe('package folders', () => {
  it('a .gladdoc folder opens and saves only changed files', async () => {
    const dir = new MemoryDirectory()
    const first = files({
      mimetype: DOC,
      'document.json': '{"format":"gladdoc","schema":1}',
      'body.gdt': 'a1b2c3d4 Hello\n',
      'comments/0001.json': '{}',
      'media/0123456789abcdef.png': 'png',
    })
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
    second.delete('comments/0001.json')
    second.set('styles/Heading1.json', strToU8('{}'))
    const result = await writePackageFolder(dir, second)
    expect(result).toMatchObject({
      // the subfolders' files before the top-level ones (a manifest is written last)
      written: ['styles/Heading1.json', 'body.gdt'],
      removed: ['comments/0001.json', 'comments'],
    })
    // the dot-files and the dot-folder are never touched or read
    expect(dir.entries.has('.git')).toBe(true)
    expect(dir.entries.has('.gitignore')).toBe(true)
    expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual([...second.keys()].sort())
  })

  it('a system file in a folder (Thumbs.db, desktop.ini) is not an entry, and a save never removes it', async () => {
    const dir = new MemoryDirectory()
    await writePackageFolder(dir, files({ mimetype: DOC, 'body.gdt': 'x\n' }))
    await dir.write('Thumbs.db', strToU8('thumbs'))
    await dir.write('desktop.ini', strToU8('[x]'))
    await dir.write('.DS_Store', strToU8('ds'))
    expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual(['body.gdt', 'mimetype'])
    const result = await writePackageFolder(dir, files({ mimetype: DOC, 'body.gdt': 'y\n' }))
    expect(result.removed).toEqual([])
    expect([...dir.entries.keys()].sort()).toEqual(
      ['.DS_Store', 'Thumbs.db', 'body.gdt', 'desktop.ini', 'mimetype'].sort(),
    )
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
      'document.json': '{\n  "a": 1\n}\n',
      'text/body.gdt': 'one\ntwo\n',
    })
    first.set('media/0123456789abcdef.png', png)
    await writePackageFolder(dir, first)
    // git on Windows (core.autocrlf, or text eol=crlf) wrote the text files with CRLF
    const crlf = (text: string) => strToU8(text.replace(/\n/g, '\r\n'))
    await dir.write('document.json', crlf('{\n  "a": 1\n}\n'))
    await (await dir.directory('text')).write('body.gdt', crlf('one\ntwo\n'))
    dir.reset()
    // the same package: nothing is written, though the bytes differ in their line ends
    const same = await writePackageFolder(dir, first)
    expect(same).toMatchObject({ written: [], removed: [] })
    expect(dir.log()).toEqual({ writes: [], removes: [] })
    // its entries come back as the folder holds them: the checkout's CRLF
    expect(strFromU8(same.entries.get('text/body.gdt')!)).toBe('one\r\ntwo\r\n')
    // one line changed: that file is written, still CRLF, and nothing else
    const next = new Map(first)
    next.set('text/body.gdt', strToU8('one\ntwo changed\n'))
    expect(await writePackageFolder(dir, next)).toMatchObject({
      written: ['text/body.gdt'],
      removed: [],
    })
    expect(strFromU8(await (await dir.directory('text')).read('body.gdt'))).toBe(
      'one\r\ntwo changed\r\n',
    )
    expect(strFromU8(await dir.read('document.json'))).toBe('{\r\n  "a": 1\r\n}\r\n')
    // an LF file stays LF, and a binary entry is written exactly as given
    const mixed = new Map(next)
    mixed.set('media/0123456789abcdef.png', strToU8('a\nb'))
    await writePackageFolder(dir, mixed)
    expect(strFromU8(await (await dir.directory('media')).read('0123456789abcdef.png'))).toBe(
      'a\nb',
    )
    const lf = new MemoryDirectory()
    await writePackageFolder(lf, first)
    await writePackageFolder(lf, next)
    expect(strFromU8(await (await lf.directory('text')).read('body.gdt'))).toBe(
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

  it('reads and writes through a File System Access directory handle', async () => {
    const root = fsaHandle('Report.gladdoc')
    const dir = fsaDirectory(root)
    await writePackageFolder(dir, files({ mimetype: DOC, 'raw/0001.xml': '<x/>' }))
    expect([...(await readPackageFolder(dir)).keys()].sort()).toEqual(['mimetype', 'raw/0001.xml'])
    await writePackageFolder(dir, files({ mimetype: DOC }))
    expect([...(await readPackageFolder(dir)).keys()]).toEqual(['mimetype'])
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

  it('a final newline in a folder mimetype file is not part of the entry', async () => {
    const dir = new MemoryDirectory('deck.glad')
    await writePackageFolder(dir, files())
    await dir.write('mimetype', strToU8(`${GLAD}\r\n`))
    expect(strFromU8((await readPackageFolder(dir)).get('mimetype')!)).toBe(GLAD)
  })
})
