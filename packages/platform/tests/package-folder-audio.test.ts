// SPDX-License-Identifier: Apache-2.0
// An audio project's folder and file saves (docs/format/gladaudio.md, The package; Limits;
// Versions): GladOffice owns only mimetype, project.json and media/<hash>.<ext> of a folder;
// a reader counts only the sounds project.json names; one check before every write.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8 } from 'fflate'
import { checkAudioSizes, unzipAudioPackage } from '../src/audio-package'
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
  async write(name: string, bytes: Uint8Array) {
    this.journal.push(`write ${this.path}${name}`)
    this.entries.set(name, bytes.slice())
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

describe('an audio project ZIP: one reader for every entry point', () => {
  it('a sound past 1 GiB unpacks as a view; two project.json and one past 64 MiB are refused before inflating', () => {
    const zip = packPackage(files({ mimetype: AUDIO, 'project.json': '{}', [A]: 'abcd' }))
    const central = new TextDecoder('latin1').decode(zip).lastIndexOf(A) - 46
    new DataView(zip.buffer).setUint32(central + 24, 1.5 * 1024 ** 3, true)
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
  const newer = packPackage(files({ mimetype: AUDIO, 'project.json': project(3, [A]), [A]: 'a' }))
  const wav = strToU8('RIFF\0\0\0\0WAVEfmt ')

  it('a file of a newer project is never written over, in any format; a missing or other file is', async () => {
    for (const bytes of [ours, wav])
      await expect(assertWritableTarget(fileTarget(newer), bytes)).rejects.toMatchObject({
        code: 'newer-file',
        message: 'Talk.gladaudio was made by a newer GladOffice; save it under another name.',
        params: { name: 'Talk.gladaudio' },
      })
    await expect(assertWritableTarget(fileTarget(ours), ours)).resolves.toBeUndefined()
    await expect(assertWritableTarget(fileTarget(wav), ours)).resolves.toBeUndefined()
    await expect(assertWritableTarget(fileTarget(undefined), ours)).resolves.toBeUndefined()
  })

  it('a project whose version cannot be read, or a file that cannot be read back, is refused, not passed', async () => {
    const damaged = ours.slice(0, ours.length - 30)
    await expect(assertWritableTarget(fileTarget(damaged), wav)).rejects.toMatchObject({
      code: 'unchecked-target',
    })
    for (const bytes of [ours, wav])
      await expect(assertWritableTarget(fileTarget('unreadable'), bytes)).rejects.toMatchObject({
        code: 'unchecked-target',
      })
    // a document's save is not an audio project's: an unreadable target is written as before
    const docx = new Uint8Array([0x50, 0x4b, 3, 4, 20, 0])
    await expect(assertWritableTarget(fileTarget('unreadable'), docx)).resolves.toBeUndefined()
    const folder = new Journaled('Talk.gladaudio')
    await folder.write('mimetype', strToU8(AUDIO))
    await folder.write('project.json', strToU8('not json'))
    await expect(
      assertWritableTarget({ kind: 'folder', name: folder.name, dir: folder }),
    ).rejects.toMatchObject({ code: 'unchecked-target' })
  })

  it('a plain Save into an open folder that became a newer project is refused, nothing written', async () => {
    const handle = fsaHandle('Talk.gladaudio')
    const dir = fsaDirectory(handle)
    await writePackageFolder(dir, files({ mimetype: AUDIO, 'project.json': project() }))
    // a checkout replaces the folder with a newer project while the tab is open
    await dir.write('project.json', strToU8(project(3, [A])))
    await expect(writeFolderHandle(handle, ours)).rejects.toMatchObject({ code: 'newer-package' })
    expect(strFromU8(await dir.read('project.json'))).toBe(project(3, [A]))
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

  it('Android: a plain Save to the document the tab opened is written; a Save As over an unread one is refused', async () => {
    const writes: string[] = []
    const saved = (name: string) => ({
      name,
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
    const storage = new MemoryStorage()
    // the document the tab opened, its version checked when it was read
    await storage.write([
      { store: 'handles', key: 't', value: { id: 't', handle: saved('Talk.gladaudio') } },
    ])
    const platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker: async () => saved('Other.gladaudio') }),
    })
    const file = { id: 't', name: 'Talk.gladaudio', bytes: ours, mimeType: AUDIO, lastModified: 1 }
    await platform.files.save(file, { extensions: ['gladaudio'] })
    expect(writes).toEqual(['Talk.gladaudio'])
    await expect(
      platform.files.save(file, { saveAs: true, extensions: ['gladaudio'] }),
    ).rejects.toMatchObject({ code: 'unchecked-target', params: { name: 'Other.gladaudio' } })
    expect(writes).toEqual(['Talk.gladaudio'])
  })
})
