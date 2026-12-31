// SPDX-License-Identifier: Apache-2.0
// An audio project's folder and file saves (docs/format/gladaudio.md, The package; Limits;
// Versions): GladOffice owns only mimetype, project.json and media/<hash>.<ext> of a folder;
// a reader counts only the sounds project.json names; one check before every write.
import { constants, deflateRawSync } from 'node:zlib'
import { describe, expect, it, vi, type MockInstance } from 'vitest'
import { deflateSync, Inflate, strFromU8, strToU8, zipSync } from 'fflate'
import { checkAudioSizes, GLADAUDIO_VERSION, unzipAudioPackage } from '../src/audio-package'
import {
  fsaDirectory,
  packPackage,
  readPackageFolder,
  unpackPackage,
  writeFolderHandle,
  writePackageFolder,
  type PackageDirectory,
} from '../src/package-folder'
import { createPlatform } from '../src/platform'
import { assertWritableTarget, blobReader, type WriteTarget } from '../src/write-guard'
import { storedMimetype } from '../src/zip-head'
import { fsaHandle } from './fsa-memory'
import { MemoryStorage } from './memory-storage'

/** the compressed bytes pushed into fflate's inflater while `push` was spied on */
const inputBytes = (push: MockInstance<Inflate['push']>) =>
  push.mock.calls.reduce((sum, [chunk]) => sum + chunk.length, 0)

/**
 * 32 MiB of zeros, raw DEFLATE: made once, by the native zlib (fflate's own takes about 0.3 s
 * idle, enough under load for the 5 s limit)
 */
let bomb: Uint8Array | undefined
const zeroBomb = () =>
  (bomb ??= new Uint8Array(deflateRawSync(new Uint8Array(32 * 1024 ** 2), { level: 1 })))

const AUDIO = 'application/vnd.gladoffice.audio+zip'
const A = 'media/0123456789abcdef.wav'
const B = 'media/fedcba9876543210.flac'
const files = (entries: Record<string, string | Uint8Array>) =>
  new Map(
    Object.entries(entries).map(([name, value]) => [
      name,
      typeof value === 'string' ? strToU8(value) : value,
    ]),
  )
/** a minor this build does not write yet */
const NEWER = GLADAUDIO_VERSION[1] + 1
const project = (minor = 0, sources: string[] = []) =>
  JSON.stringify({
    format: 'gladaudio',
    schema: 1,
    ...(minor ? { minor } : {}),
    sources: sources.map((file) => ({ file })),
  })

/** a folder in memory whose writes and removes, below it too, go into one journal in order */
class Journaled implements PackageDirectory {
  readonly entries = new Map<string, Uint8Array | Journaled>()
  readonly name: string
  readonly journal: string[]
  readonly path: string
  /** sizes the listing gives, as the desktop app's does */
  sized = false
  constructor(name: string, journal: string[] = [], path = '') {
    this.name = name
    this.journal = journal
    this.path = path
  }
  async list() {
    return [...this.entries].map(([name, value]) =>
      value instanceof Journaled
        ? { name, kind: 'directory' as const }
        : { name, kind: 'file' as const, ...(this.sized ? { size: value.length } : {}) },
    )
  }
  async read(name: string, max?: number) {
    const value = this.entries.get(name)
    if (!(value instanceof Uint8Array)) throw new Error(`no file ${name}`)
    if (max !== undefined && value.length > max) throw new Error(`${name} is larger than ${max}`)
    this.journal.push(`read ${this.path}${name}`)
    return value.slice()
  }
  async size(name: string) {
    const value = this.entries.get(name)
    if (!(value instanceof Uint8Array)) throw new Error(`no file ${name}`)
    return value.length
  }
  /** a write that lands short: a browser's failed write leaves the file, empty */
  short = new Set<string>()
  async write(name: string, bytes: Uint8Array) {
    this.journal.push(`write ${this.path}${name}`)
    this.entries.set(name, this.short.has(name) ? new Uint8Array() : bytes.slice())
  }
  async remove(name: string) {
    this.journal.push(`remove ${this.path}${name}`)
    this.entries.delete(name)
  }
  async directory(name: string, create = false) {
    const value = this.entries.get(name)
    if (value instanceof Journaled) return value
    if (!create || value) throw new Error(`no folder ${name}`)
    const made = new Journaled(name, this.journal, `${this.path}${name}/`)
    made.sized = this.sized
    made.short = this.short
    this.entries.set(name, made)
    return made
  }
}

describe('an audio project folder: what GladOffice owns', () => {
  it('a folder save writes the new sounds first, project.json last, and removes old sounds only then', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a' }),
    )
    dir.journal.length = 0
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': project(0, [B]), [B]: 'b' }),
    )
    expect(dir.journal.filter((line) => !line.startsWith('read'))).toEqual([
      `write ${B}`,
      'write project.json',
      `remove ${A}`,
    ])
  })

  it('files GladOffice does not own are never read, written or removed, even when edited between open and save', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a' }),
    )
    await dir.write('notes.txt', strToU8('first'))
    await dir.write('1', strToU8('a numeric name'))
    const notes = await dir.directory('notes', true)
    await notes.write('take.txt', strToU8('x'))
    dir.journal.length = 0
    const opened = await readPackageFolder(dir)
    expect([...opened.keys()]).toEqual(['mimetype', A, 'project.json'])
    expect(dir.journal.some((line) => /notes|read 1$/.test(line))).toBe(false)
    // the folder opens as a project: mimetype is its first entry whatever the other names
    expect(storedMimetype(packPackage(opened))).toBe(AUDIO)
    // someone edits the note; an unchanged save hands the same entries back
    await dir.write('notes.txt', strToU8('edited'))
    dir.journal.length = 0
    await writePackageFolder(dir, opened)
    expect(dir.journal.filter((line) => !line.startsWith('read'))).toEqual([])
    expect(strFromU8(dir.entries.get('notes.txt') as Uint8Array)).toBe('edited')
    expect(dir.entries.get('1')).toBeDefined()
    expect(notes.entries.get('take.txt')).toBeDefined()
  })

  it('a file named media is refused, never removed to make the folder', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(dir, files({ mimetype: AUDIO, 'project.json': project() }))
    await dir.write('media', strToU8('mine'))
    await expect(
      writePackageFolder(
        dir,
        files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a' }),
      ),
    ).rejects.toMatchObject({ code: 'not-a-package' })
    expect(strFromU8(dir.entries.get('media') as Uint8Array)).toBe('mine')
  })

  it('a sound no project.json names (a save cut short) is neither read nor counted; the next save removes it', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a' }),
    )
    const media = await dir.directory('media')
    await media.write(B.slice(6), strToU8('left behind'))
    dir.journal.length = 0
    const opened = await readPackageFolder(dir)
    expect(opened.has(B)).toBe(false)
    expect(dir.journal).not.toContain(`read ${B}`)
    await writePackageFolder(dir, opened)
    expect(media.entries.has(B.slice(6))).toBe(false)
    // the reader's limit counts mimetype, project.json and the sounds it names, no more
    const big = new Uint8Array(1)
    Object.defineProperty(big, 'length', { value: 2 * 1024 ** 3 })
    expect(() => checkAudioSizes(new Map([...opened, [B, big]]))).not.toThrow()
  })

  it('sizes are checked from the listing before a file is read', async () => {
    const dir = new Journaled('Talk.gladaudio')
    dir.sized = true
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': new Uint8Array(64 * 1024 ** 2 + 1) }),
    )
    dir.journal.length = 0
    await expect(readPackageFolder(dir)).rejects.toThrow(/project\.json is larger than/)
    expect(dir.journal).toEqual(['read mimetype', 'read mimetype'])
  })
})

describe('an audio project folder: a save cut short, and another kind of document', () => {
  it('a retried save rewrites a sound a failed write left short, and writes project.json only once every sound is verified', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(dir, files({ mimetype: AUDIO, 'project.json': project() }))
    const name = A.slice(6)
    dir.short.add(name)
    const next = files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'abcd' })
    // the sound lands empty under its hash name: nothing names it
    await expect(writePackageFolder(dir, next)).rejects.toThrow(/media\/0123456789abcdef\.wav/)
    expect(strFromU8(dir.entries.get('project.json') as Uint8Array)).toBe(project())
    // the retry: the listing gives no size, so the size is asked, and the sound written again
    dir.short.clear()
    dir.journal.length = 0
    await writePackageFolder(dir, next)
    expect(dir.journal.filter((line) => line.startsWith('write'))).toEqual([
      `write ${A}`,
      'write project.json',
    ])
    const media = (await dir.directory('media')) as Journaled
    expect(strFromU8(media.entries.get(name) as Uint8Array)).toBe('abcd')
    // a sound there at the right size is the same sound: not written again
    dir.journal.length = 0
    await writePackageFolder(dir, next)
    expect(dir.journal.filter((line) => line.startsWith('write'))).toEqual([])
  })

  it('a package of another kind is never written into an audio folder, nor an audio project into another package', async () => {
    const dir = new Journaled('Song.gladaudio')
    await writePackageFolder(dir, files({ mimetype: AUDIO, 'project.json': project() }))
    await dir.write('notes.txt', strToU8('mine'))
    const doc = files({
      mimetype: 'application/vnd.gladoffice.document+zip',
      'document.json': '{}',
    })
    await expect(writePackageFolder(dir, doc)).rejects.toMatchObject({
      code: 'other-kind',
      params: { name: 'Song.gladaudio' },
    })
    expect(strFromU8(dir.entries.get('notes.txt') as Uint8Array)).toBe('mine')
    expect(dir.entries.has('document.json')).toBe(false)
    const other = new Journaled('Report.gladdoc')
    await writePackageFolder(other, doc)
    await expect(
      writePackageFolder(other, files({ mimetype: AUDIO, 'project.json': project() })),
    ).rejects.toMatchObject({ code: 'other-kind' })
  })

  it('a mimetype larger than a reader reads is refused from the listing, never read', async () => {
    const dir = new Journaled('Talk.gladaudio')
    dir.sized = true
    await dir.write('mimetype', new Uint8Array(4097))
    dir.journal.length = 0
    await expect(readPackageFolder(dir)).rejects.toMatchObject({ code: 'not-a-package' })
    await expect(
      assertWritableTarget({ kind: 'folder', name: dir.name, dir }),
    ).rejects.toMatchObject({ code: 'unchecked-target' })
    expect(dir.journal.filter((line) => line.startsWith('read'))).toEqual([])
  })
})

describe('an audio project ZIP: one reader for every entry point', () => {
  it('the ZIP counts only the sounds project.json names, and reads nothing else', () => {
    const left = 'media/1111111111111111.wav'
    const zip = packPackage(
      files({
        mimetype: AUDIO,
        'project.json': project(0, [A]),
        [A]: 'abcd',
        [left]: 'left behind',
      }),
    )
    // the leftover take declares 2.5 GiB: not named, so neither counted nor read
    const text = new TextDecoder('latin1').decode(zip)
    new DataView(zip.buffer).setUint32(text.lastIndexOf(left) - 46 + 24, 2.5 * 1024 ** 3, true)
    const entries = unzipAudioPackage(zip)
    expect([...entries.keys()].sort()).toEqual([A, 'mimetype', 'project.json'])
  })

  it('a stored sound unpacks as a view; two project.json and one past 64 MiB are refused before inflating', () => {
    const zip = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'abcd' }),
    )
    const entries = unpackPackage(zip)
    expect(entries.get(A)!.buffer).toBe(zip.buffer)
    expect(strFromU8(entries.get(A)!)).toBe('abcd')

    const big = packPackage(files({ mimetype: AUDIO, 'project.json': '{}' }))
    const at = new TextDecoder('latin1').decode(big).lastIndexOf('project.json') - 46
    new DataView(big.buffer).setUint32(at + 24, 65 * 1024 ** 2, true)
    expect(() => unpackPackage(big)).toThrow(/project\.json declares more than 64 MiB/)
    expect(() => unzipAudioPackage(big)).toThrow(/project\.json declares more than 64 MiB/)

    // the same entry twice: the central directory names project.json again
    const twice = packPackage(
      files({ mimetype: AUDIO, 'project.json': '{}', 'project.jsoo': '{}' }),
    )
    const text = new TextDecoder('latin1').decode(twice)
    for (let i = text.indexOf('project.jsoo'); i >= 0; i = text.indexOf('project.jsoo', i + 1))
      twice[i + 11] = 'n'.charCodeAt(0)
    expect(() => unpackPackage(twice)).toThrow(/project\.json: the entry is there twice/)
  })
})

/** a file target over bytes, or one that cannot be read back (Android's saved documents) */
const fileTarget = (bytes: Uint8Array | undefined | 'unreadable'): WriteTarget => ({
  kind: 'file',
  name: 'Talk.gladaudio',
  open: async () => {
    if (bytes === 'unreadable') throw new Error('Reading a saved document is not available')
    return bytes && blobReader(new Blob([bytes.slice()]))
  },
})

describe('one check before every write', () => {
  const ours = packPackage(files({ mimetype: AUDIO, 'project.json': project() }))
  const newer = packPackage(
    files({ mimetype: AUDIO, 'project.json': project(NEWER, [A]), [A]: 'a' }),
  )
  const wav = strToU8('RIFF\0\0\0\0WAVEfmt ')

  it('a file of a newer project is never written over, in any format; a missing or other file is', async () => {
    await expect(assertWritableTarget(fileTarget(newer))).rejects.toMatchObject({
      code: 'newer-file',
      message: 'Talk.gladaudio was made by a newer GladOffice; save it under another name.',
      params: { name: 'Talk.gladaudio' },
    })
    await expect(assertWritableTarget(fileTarget(ours))).resolves.toBeUndefined()
    await expect(assertWritableTarget(fileTarget(wav))).resolves.toBeUndefined()
    await expect(assertWritableTarget(fileTarget(undefined))).resolves.toBeUndefined()
  })

  it('a project whose version cannot be read, or a file that cannot be read back, is refused, not passed', async () => {
    const damaged = ours.slice(0, ours.length - 30)
    await expect(assertWritableTarget(fileTarget(damaged))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
    await expect(assertWritableTarget(fileTarget('unreadable'))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
    const folder = new Journaled('Talk.gladaudio')
    await folder.write('mimetype', strToU8(AUDIO))
    await folder.write('project.json', strToU8('not json'))
    await expect(
      assertWritableTarget({ kind: 'folder', name: folder.name, dir: folder }),
    ).rejects.toMatchObject({ code: 'unchecked-target' })
  })

  it('a target ZIP naming project.json twice, or one too large to read for its version, is refused', async () => {
    // a newer project.json appended after the first: which one counts is not known
    const twice = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(), 'project.jsoo': project(NEWER) }),
    )
    const text = new TextDecoder('latin1').decode(twice)
    for (let i = text.indexOf('project.jsoo'); i >= 0; i = text.indexOf('project.jsoo', i + 1))
      twice[i + 11] = 'n'.charCodeAt(0)
    await expect(assertWritableTarget(fileTarget(twice))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
    // a central directory declaring a compressed project.json past 64 MiB: not read
    const big = packPackage(files({ mimetype: AUDIO, 'project.json': project() }))
    const at = new TextDecoder('latin1').decode(big).lastIndexOf('project.json') - 46
    new DataView(big.buffer).setUint32(at + 20, 65 * 1024 ** 2, true)
    const reads: [number, number][] = []
    const target: WriteTarget = {
      kind: 'file',
      name: 'Talk.gladaudio',
      open: async () => {
        const inner = blobReader(new Blob([big.slice()]))
        return {
          size: inner.size,
          read: (from, to) => (reads.push([from, to]), inner.read(from, to)),
        }
      },
    }
    await expect(assertWritableTarget(target)).rejects.toMatchObject({ code: 'unchecked-target' })
    expect(reads.every(([from, to]) => to - from <= 64 * 1024 ** 2)).toBe(true)
  })

  it('an audio folder without a readable project.json is refused and its sounds are kept', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a' }),
    )
    // a sync cut short: the marker is there, the manifest not yet
    await dir.remove('project.json')
    await expect(
      assertWritableTarget({ kind: 'folder', name: dir.name, dir }),
    ).rejects.toMatchObject({ code: 'unchecked-target' })
    const handle = fsaHandle('Talk.gladaudio')
    const fsa = fsaDirectory(handle)
    await writePackageFolder(
      fsa,
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a' }),
    )
    await fsa.remove('project.json', 'file')
    await expect(writeFolderHandle(handle, ours)).rejects.toMatchObject({
      code: 'unchecked-target',
    })
    expect(strFromU8(await (await fsa.directory('media')).read(A.slice(6)))).toBe('a')
  })

  it('a plain Save into an open folder that became a newer project is refused, nothing written', async () => {
    const handle = fsaHandle('Talk.gladaudio')
    const dir = fsaDirectory(handle)
    await writePackageFolder(dir, files({ mimetype: AUDIO, 'project.json': project() }))
    // a checkout replaces the folder with a newer project while the tab is open
    await dir.write('project.json', strToU8(project(NEWER, [A])))
    await expect(writeFolderHandle(handle, ours)).rejects.toMatchObject({ code: 'newer-package' })
    expect(strFromU8(await dir.read('project.json'))).toBe(project(NEWER, [A]))
  })

  it('Save As a WAV over a file holding a newer project is refused by the platform', async () => {
    let written = false
    const target = {
      name: 'Interview.wav',
      getFile: async () => new File([newer.slice()], 'Interview.wav'),
      createWritable: async () => ({
        write: async () => {
          written = true
        },
        close: async () => {},
      }),
    }
    const platform = createPlatform({
      storage: new MemoryStorage(),
      pickers: () => ({ showSaveFilePicker: async () => target }),
    })
    await expect(
      platform.files.save(
        { id: 't', name: 'Interview.wav', bytes: wav, mimeType: 'audio/wav', lastModified: 1 },
        { saveAs: true, extensions: ['wav'] },
      ),
    ).rejects.toMatchObject({ code: 'newer-file' })
    expect(written).toBe(false)
  })

  it("a target that cannot be read back is written only where the platform never reads documents back: the tab's own document, or one its picker made in this save", async () => {
    const writes: string[] = []
    /** a handle whose reading fails; Android's documents say the platform never reads them */
    const unreadable = (name: string, flags: { writeOnly?: true; created?: true } = {}) => ({
      name,
      ...flags,
      getFile: async (): Promise<File> => {
        throw new Error('Reading a saved document is not available')
      },
      createWritable: async () => ({
        write: async () => {
          writes.push(name)
        },
        close: async () => {},
      }),
    })
    const save = async (
      stored: ReturnType<typeof unreadable> | undefined,
      picked: ReturnType<typeof unreadable>,
      bytes: Uint8Array,
      saveAs: boolean,
    ) => {
      const storage = new MemoryStorage()
      if (stored)
        await storage.write([{ store: 'handles', key: 't', value: { id: 't', handle: stored } }])
      const platform = createPlatform({
        storage,
        pickers: () => ({ showSaveFilePicker: async () => picked }),
      })
      const name = picked.name
      return platform.files.save(
        { id: 't', name, bytes, mimeType: 'application/octet-stream', lastModified: 1 },
        { saveAs, extensions: [name.split('.').pop()!] },
      )
    }
    const docx = new Uint8Array([0x50, 0x4b, 3, 4, 20, 0])
    // Android: the document the tab opened, its version checked when it was read
    const android = unreadable('Talk.gladaudio', { writeOnly: true })
    await save(android, unreadable('Other.gladaudio'), ours, false)
    // Android's first save: its picker made the document in this save
    await save(
      undefined,
      unreadable('New.gladaudio', { writeOnly: true, created: true }),
      ours,
      true,
    )
    await save(undefined, unreadable('Take.wav', { writeOnly: true, created: true }), wav, true)
    expect(writes).toEqual(['Talk.gladaudio', 'New.gladaudio', 'Take.wav'])
    // a document the platform never reads that this save did not make: refused
    await expect(
      save(undefined, unreadable('Old.gladaudio', { writeOnly: true }), ours, true),
    ).rejects.toMatchObject({ code: 'unchecked-target', params: { name: 'Old.gladaudio' } })
    // any other read failure is refused, the tab's own file and a document's output alike
    await expect(
      save(unreadable('Talk.gladaudio'), unreadable('Other.gladaudio'), ours, false),
    ).rejects.toMatchObject({ code: 'unchecked-target' })
    await expect(save(undefined, unreadable('Report.docx'), docx, true)).rejects.toMatchObject({
      code: 'unchecked-target',
    })
    expect(writes).toEqual(['Talk.gladaudio', 'New.gladaudio', 'Take.wav'])
  })
})

/** a ZIP built by hand: each entry's data as given, its declared size as given */
function rawZip(entries: { name: string; data: Uint8Array; size: number; deflated?: true }[]) {
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const { name, data, size, deflated } of entries) {
    const nameBytes = strToU8(name)
    const local = new Uint8Array(30 + nameBytes.length)
    const l = new DataView(local.buffer)
    l.setUint32(0, 0x04034b50, true)
    l.setUint16(8, deflated ? 8 : 0, true)
    l.setUint32(18, data.length, true)
    l.setUint32(22, size, true)
    l.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    const record = new Uint8Array(46 + nameBytes.length)
    const r = new DataView(record.buffer)
    r.setUint32(0, 0x02014b50, true)
    r.setUint16(10, deflated ? 8 : 0, true)
    r.setUint32(20, data.length, true)
    r.setUint32(24, size, true)
    r.setUint16(28, nameBytes.length, true)
    r.setUint32(42, offset, true)
    record.set(nameBytes, 46)
    parts.push(local, data)
    central.push(record)
    offset += local.length + data.length
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true)
  e.setUint16(8, entries.length, true)
  e.setUint16(10, entries.length, true)
  e.setUint32(12, cdSize, true)
  e.setUint32(16, offset, true)
  const out = new Uint8Array(offset + cdSize + 22)
  let at = 0
  for (const part of [...parts, ...central, end]) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** the bytes of a ZIP with the central directory's size of `name`'s record set to `size` */
function declared(zip: Uint8Array, name: string, size: number): Uint8Array {
  const out = zip.slice()
  const at = new TextDecoder('latin1').decode(out).lastIndexOf(name) - 46
  new DataView(out.buffer).setUint32(at + 24, size, true)
  return out
}

describe('an audio project ZIP read strictly, and never inflated past what it declares', () => {
  it('an entry that inflates past its declared size is refused the moment it passes it, never inflated whole', async () => {
    // 32 MiB of zeros declared as 4 KiB: refused within the first slice of output
    const bomb = zeroBomb()
    const zip = rawZip([
      { name: 'mimetype', data: strToU8(AUDIO), size: AUDIO.length },
      { name: 'project.json', data: bomb, size: 4096, deflated: true },
    ])
    // what the inflater was fed, not the clock: a loaded machine makes any time limit flaky
    const fed = vi.spyOn(Inflate.prototype, 'push')
    try {
      expect(() => unzipAudioPackage(zip)).toThrow(/project\.json inflates past its declared size/)
      expect(inputBytes(fed)).toBeLessThanOrEqual(2 * 4096)
      fed.mockClear()
      await expect(assertWritableTarget(fileTarget(zip))).rejects.toMatchObject({
        code: 'unchecked-target',
      })
      expect(inputBytes(fed)).toBeLessThanOrEqual(2 * 4096)
      expect(bomb.length).toBeGreaterThan(4 * 4096)
    } finally {
      fed.mockRestore()
    }
  })

  it('a central directory whose record count and length disagree is refused by the reader and the guard', async () => {
    // a newer project.json appended: the count names it, the recorded length ends before it
    const twice = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(), 'project.jsoo': project(NEWER) }),
    )
    const text = new TextDecoder('latin1').decode(twice)
    for (let i = text.indexOf('project.jsoo'); i >= 0; i = text.indexOf('project.jsoo', i + 1))
      twice[i + 11] = 'n'.charCodeAt(0)
    const view = new DataView(twice.buffer)
    const eocd = twice.length - 22
    const last = text.lastIndexOf('PK\x01\x02')
    view.setUint32(eocd + 12, last - view.getUint32(eocd + 16, true), true)
    expect(() => unzipAudioPackage(twice)).toThrow(/central directory/)
    await expect(assertWritableTarget(fileTarget(twice))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
  })

  it("a 1.0 ZIP holding a file that is not an entry of a project is refused; a newer minor's is left unread", () => {
    const notes = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(0, [A]), [A]: 'a', 'notes.txt': 'mine' }),
    )
    expect(() => unzipAudioPackage(notes)).toThrow(/notes\.txt: not an entry of an audio project/)
    const newer = packPackage(
      files({
        mimetype: AUDIO,
        'project.json': project(NEWER, [A]),
        [A]: 'a',
        'automation.json': '{}',
      }),
    )
    expect([...unzipAudioPackage(newer).keys()].sort()).toEqual([A, 'mimetype', 'project.json'])
  })

  it('the 2 GiB in all counts mimetype and project.json too, before anything inflates', () => {
    const zip = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(0, [B]), [B]: 'b'.repeat(64) }),
    )
    expect(() => unzipAudioPackage(declared(zip, B, 2 * 1024 ** 3 - 8))).toThrow(
      /larger than 2 GiB in all/,
    )
  })

  it('a first entry claiming a mimetype larger than 4 KiB is not read as one', () => {
    const zip = zipSync({ mimetype: [new Uint8Array(8192).fill(0x61), { level: 0 }] })
    expect(storedMimetype(zip)).toBeUndefined()
  })
})

describe('an audio project ZIP: the fifth review', () => {
  it('a DEFLATE stream that ends before its compressed data does is refused at once, its tail never copied', async () => {
    const json = strToU8(project())
    const stream = deflateSync(json)
    const data = new Uint8Array(stream.length + 32 * 1024 ** 2)
    data.set(stream)
    const zip = rawZip([
      { name: 'mimetype', data: strToU8(AUDIO), size: AUDIO.length },
      { name: 'project.json', data, size: json.length, deflated: true },
    ])
    const started = performance.now()
    expect(() => unzipAudioPackage(zip)).toThrow(/project\.json has data after its end/)
    // Hang guard: refused at the stream's end, before the 32 MiB tail is read
    expect(performance.now() - started).toBeLessThan(250)
    // the guard reads the compressed data within its 64 MiB, then refuses it the same way
    await expect(assertWritableTarget(fileTarget(zip))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
  })

  it('a central directory that does not end where its end record starts is refused by the reader and the guard', async () => {
    // count and length agree, and both leave out the appended newer project.json
    const twice = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(), 'project.jsoo': project(NEWER) }),
    )
    const text = new TextDecoder('latin1').decode(twice)
    for (let i = text.indexOf('project.jsoo'); i >= 0; i = text.indexOf('project.jsoo', i + 1))
      twice[i + 11] = 'n'.charCodeAt(0)
    const view = new DataView(twice.buffer)
    const eocd = twice.length - 22
    const last = text.lastIndexOf('PK\x01\x02')
    view.setUint16(eocd + 8, view.getUint16(eocd + 8, true) - 1, true)
    view.setUint16(eocd + 10, view.getUint16(eocd + 10, true) - 1, true)
    view.setUint32(eocd + 12, last - view.getUint32(eocd + 16, true), true)
    expect(() => unzipAudioPackage(twice)).toThrow(/central directory/)
    await expect(assertWritableTarget(fileTarget(twice))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
  })

  it('a 1.0 ZIP holding a media file of an extension no reader reads is refused', () => {
    const cue = 'media/0123456789abcdef.cue'
    const zip = packPackage(files({ mimetype: AUDIO, 'project.json': project(), [cue]: 'TITLE x' }))
    expect(() => unzipAudioPackage(zip)).toThrow(/\.cue: not an entry of an audio project/)
  })

  it("a newer minor's source of an extension no reader reads is never inflated", () => {
    const xyz = 'media/0123456789abcdef.xyz'
    const zip = rawZip([
      { name: 'mimetype', data: strToU8(AUDIO), size: AUDIO.length },
      {
        name: 'project.json',
        data: strToU8(project(NEWER, [xyz])),
        size: project(NEWER, [xyz]).length,
      },
      { name: xyz, data: deflateSync(new Uint8Array(16)), size: 1024 ** 3, deflated: true },
    ])
    expect([...unzipAudioPackage(zip).keys()].sort()).toEqual(['mimetype', 'project.json'])
  })

  it('a central directory counting more entries than the limit is refused before a name is read', () => {
    const zip = packPackage(files({ mimetype: AUDIO, 'project.json': project() }))
    const view = new DataView(zip.buffer)
    view.setUint16(zip.length - 22 + 10, 60_000, true)
    expect(() => unzipAudioPackage(zip)).toThrow(/more than 20000 entries/)
  })
})

describe('an audio project ZIP: the sixth review', () => {
  /** a project.json of `size` bytes, its text varied so that compressors make every kind of block */
  const jsonOf = (size: number) => {
    let words = ''
    for (let i = 0; words.length < size; i++) words += `take ${(i * 2654435761) % 99991} `
    const text = JSON.stringify({ format: 'gladaudio', schema: 1, sources: [], note: '' })
    return strToU8(text.replace('"note":""', `"note":"${words.slice(0, size - text.length)}"`))
  }
  const zipped = (json: Uint8Array, data: Uint8Array) =>
    rawZip([
      { name: 'mimetype', data: strToU8(AUDIO), size: AUDIO.length },
      { name: 'project.json', data, size: json.length, deflated: true },
    ])

  it('valid DEFLATE streams of every kind of block open and pass the guard: stored, fixed, dynamic, many blocks', async () => {
    for (const size of [4096, 300_000]) {
      const json = jsonOf(size)
      for (const options of [
        { level: 0 },
        { level: 1 },
        { level: 9 },
        { level: 6, strategy: constants.Z_FIXED },
        { level: 6, strategy: constants.Z_HUFFMAN_ONLY },
        { level: 6, strategy: constants.Z_RLE },
        { level: 9, memLevel: 1 },
      ]) {
        const zip = zipped(json, new Uint8Array(deflateRawSync(json, options)))
        expect(strFromU8(unzipAudioPackage(zip).get('project.json')!)).toBe(strFromU8(json))
        await expect(assertWritableTarget(fileTarget(zip))).resolves.toBeUndefined()
      }
      // fflate's own
      const zip = zipped(json, deflateSync(json, { level: 9 }))
      expect(unzipAudioPackage(zip).get('project.json')!.length).toBe(size)
    }
  })

  it('a stream that inflates past its declared size, or has any byte after its final block, is refused fast', () => {
    const json = jsonOf(4096)
    const stream = new Uint8Array(deflateRawSync(json, { level: 0 }))
    const tail = new Uint8Array(stream.length + 32 * 1024 ** 2)
    tail.set(stream)
    const fed = vi.spyOn(Inflate.prototype, 'push')
    try {
      expect(() => unzipAudioPackage(zipped(json, tail))).toThrow(/has data after its end/)
      // the 32 MiB tail is never fed to the inflater, slice by slice
      expect(inputBytes(fed)).toBeLessThanOrEqual(stream.length + 4096)
    } finally {
      fed.mockRestore()
    }
    // one byte after the final block, inside the last slice: refused too
    for (const options of [{ level: 0 }, { level: 9 }]) {
      const short = new Uint8Array(deflateRawSync(json, options))
      const padded = new Uint8Array(short.length + 1)
      padded.set(short)
      expect(() => unzipAudioPackage(zipped(json, padded))).toThrow(/has data after its end/)
    }
    expect(() => unzipAudioPackage(zipped(new Uint8Array(4096), zeroBomb()))).toThrow(
      /inflates past its declared size/,
    )
  })

  it('the guard counts the entries as the reader does, before reading a name', async () => {
    // 20 001 real records of short names: well under the directory's byte cap
    const zip = rawZip([
      { name: 'mimetype', data: strToU8(AUDIO), size: AUDIO.length },
      { name: 'project.json', data: strToU8(project()), size: project().length },
      ...Array.from({ length: 19_999 }, (_, i) => ({
        name: `n${i}`,
        data: new Uint8Array(),
        size: 0,
      })),
    ])
    expect(() => unzipAudioPackage(zip)).toThrow(/more than 20000 entries/)
    await expect(assertWritableTarget(fileTarget(zip))).rejects.toMatchObject({
      code: 'unchecked-target',
    })
  })
})
