// SPDX-License-Identifier: Apache-2.0
// The .glad package's container and its folder form (docs/spec/editors/design.md, The
// folder form).
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import {
  readGladFolder,
  unzipGlad,
  writeGladFolder,
  zipGlad,
  type GladEntries,
  type GladFolder,
} from '../src/glad-container'
import { GLAD_MIMETYPE } from '../src/zip-head'

const encode = (text: string) => new TextEncoder().encode(text)

/** a folder in memory, with a log of what was written and removed */
function memoryFolder(files: Record<string, Uint8Array> = {}) {
  const log: string[] = []
  const folder: GladFolder = {
    async list(dir) {
      const names = Object.keys(files)
      if (dir === 'media')
        return names.filter((n) => n.startsWith('media/')).map((n) => n.slice(6))
      return [...new Set(names.map((n) => n.split('/')[0]!))]
    },
    async read(path) {
      const file = files[path]
      if (!file) throw new Error(`no ${path}`)
      return file
    },
    async write(path, bytes) {
      log.push(`write ${path}`)
      files[path] = bytes
    },
    async remove(path) {
      log.push(`remove ${path}`)
      delete files[path]
    },
  }
  return { folder, files, log }
}

const media = (n: number) => `media/${String(n).repeat(16)}.png`

function entries(): GladEntries {
  return {
    mimetype: encode(GLAD_MIMETYPE),
    kind: encode('deck'),
    'document.json': encode('{\n  "schema": 4\n}\n'),
    [media(2)]: new Uint8Array([2, 2]),
    [media(1)]: new Uint8Array([1]),
  }
}

describe('.glad container', () => {
  it('writes the entries in their fixed order: mimetype, kind, document.json, media by name', () => {
    const names: string[] = []
    unzipSync(zipGlad(entries()), {
      filter(file) {
        names.push(file.name)
        return false
      },
    })
    expect(names).toEqual(['mimetype', 'kind', 'document.json', media(1), media(2)])
  })

  it('a folder written from a package zips back to the same bytes', async () => {
    const zip = zipGlad(entries())
    const { folder } = memoryFolder()
    await writeGladFolder(folder, unzipGlad(zip))
    expect(zipGlad(await readGladFolder(folder))).toEqual(zip)
  })

  it('a folder is a .glad only with a mimetype file naming the package', async () => {
    await expect(readGladFolder(memoryFolder({ 'document.json': encode('{}') }).folder)).rejects.toThrow(
      /not a GladOffice package folder/,
    )
    await expect(
      readGladFolder(memoryFolder({ mimetype: encode('application/epub+zip') }).folder),
    ).rejects.toThrow(/not a GladOffice package folder/)
    // a final newline a checkout or an editor added is not part of the entry
    const read = await readGladFolder(
      memoryFolder({ mimetype: encode(`${GLAD_MIMETYPE}\r\n`), kind: encode('video\n') }).folder,
    )
    expect(new TextDecoder().decode(read.mimetype)).toBe(GLAD_MIMETYPE)
    expect(new TextDecoder().decode(read.kind)).toBe('video')
  })

  it('a folder save writes only changed files and removes media no longer used', async () => {
    const { folder, log } = memoryFolder()
    await writeGladFolder(folder, entries())
    expect(log).toEqual([
      `write ${media(1)}`,
      `write ${media(2)}`,
      'write document.json',
      'write kind',
      'write mimetype',
    ])
    log.length = 0
    await writeGladFolder(folder, entries())
    expect(log).toEqual([])
    const next = entries()
    delete next[media(2)]
    delete next.kind
    next['document.json'] = encode('{\n  "schema": 4,\n  "name": "x"\n}\n')
    await writeGladFolder(folder, next)
    expect(log).toEqual(['write document.json', `remove ${media(2)}`, 'remove kind'])
  })

  it('a folder save leaves files that are not part of the package', async () => {
    const { folder, files } = memoryFolder({
      '.gitattributes': encode('* text'),
      'README.md': encode('notes'),
      'media/notes.txt': encode('mine'),
    })
    await writeGladFolder(folder, entries())
    expect(Object.keys(files).sort()).toEqual(
      ['.gitattributes', 'README.md', 'document.json', 'kind', media(1), media(2), 'media/notes.txt', 'mimetype'].sort(),
    )
    // and reading ignores them
    expect(Object.keys(await readGladFolder(folder))).not.toContain('README.md')
  })

  it('refuses bytes that are not a package', () => {
    expect(() => unzipGlad(encode('{"schema":4}'))).toThrow(/not a GladOffice package/)
  })
})
