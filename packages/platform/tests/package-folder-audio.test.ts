// SPDX-License-Identifier: Apache-2.0
// An audio project's folder and file saves (docs/format/gladaudio.md, The package; Versions):
// a save cut short leaves the previous one whole, a folder is read within the project's
// limits, a sound past 1 GiB still saves as a folder, and a newer project's file is never
// written over.
import { describe, expect, it } from 'vitest'
import { strToU8 } from 'fflate'
import {
  fsaDirectory,
  packPackage,
  readPackageFolder,
  refuseNewerFile,
  unpackPackage,
  writePackageFolder,
  type PackageDirectory,
} from '../src/package-folder'
import { fsaHandle } from './fsa-memory'

const AUDIO = 'application/vnd.gladoffice.audio+zip'
const files = (entries: Record<string, string | Uint8Array>) =>
  new Map(
    Object.entries(entries).map(([name, value]) => [
      name,
      typeof value === 'string' ? strToU8(value) : value,
    ]),
  )

/** a folder in memory whose writes and removes, below it too, go into one journal in order */
class Journaled implements PackageDirectory {
  readonly entries = new Map<string, Uint8Array | Journaled>()
  readonly name: string
  readonly journal: string[]
  readonly path: string
  constructor(name: string, journal: string[] = [], path = '') {
    this.name = name
    this.journal = journal
    this.path = path
  }
  async list() {
    return [...this.entries].map(([name, value]) => ({
      name,
      kind: value instanceof Journaled ? ('directory' as const) : ('file' as const),
    }))
  }
  async read(name: string) {
    return (this.entries.get(name) as Uint8Array).slice()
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
    this.entries.set(name, made)
    return made
  }
}

const project = (minor?: number) =>
  JSON.stringify({ format: 'gladaudio', schema: 1, ...(minor ? { minor } : {}) })

describe('audio project folders and files', () => {
  it('a folder save writes the new sounds first, project.json last, and removes old sounds only then', async () => {
    const dir = new Journaled('Talk.gladaudio')
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': '{"v":1}', 'media/0123456789abcdef.wav': 'a' }),
    )
    dir.journal.length = 0
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': '{"v":2}', 'media/fedcba9876543210.flac': 'b' }),
    )
    expect(dir.journal).toEqual([
      'write media/fedcba9876543210.flac',
      'write project.json',
      'remove media/0123456789abcdef.wav',
    ])
  })

  it('an audio folder is read within its limits: a project.json past 64 MiB is refused unread', async () => {
    const root = fsaHandle('Talk.gladaudio')
    const dir = fsaDirectory(root)
    await writePackageFolder(
      dir,
      files({ mimetype: AUDIO, 'project.json': new Uint8Array(64 * 1024 ** 2 + 1) }),
    )
    await expect(readPackageFolder(dir)).rejects.toThrow(/project\.json is larger than/)
  })

  it('an audio ZIP unpacks for a folder save with a sound past 1 GiB, its sounds as views', () => {
    const name = 'media/0123456789abcdef.wav'
    const zip = packPackage(files({ mimetype: AUDIO, 'project.json': '{}', [name]: 'abcd' }))
    // the central directory says the sound is 1.5 GiB: within an audio project's 2 GiB
    const text = new TextDecoder('latin1').decode(zip)
    const central = text.lastIndexOf(name) - 46
    new DataView(zip.buffer).setUint32(central + 24, 1.5 * 1024 ** 3, true)
    const entries = unpackPackage(zip)
    expect(entries.get(name)!.buffer).toBe(zip.buffer)
    expect(new TextDecoder().decode(entries.get(name))).toBe('abcd')
  })

  it('a Save As never writes a project over a file of a newer version', async () => {
    const ours = packPackage(files({ mimetype: AUDIO, 'project.json': project() }))
    const fileOf = (bytes: Uint8Array) => ({
      name: 'Talk.gladaudio',
      getFile: async () => new File([bytes.slice()], 'Talk.gladaudio'),
    })
    const newer = packPackage(
      files({ mimetype: AUDIO, 'project.json': project(3), 'media/0123456789abcdef.wav': 'a' }),
    )
    await expect(refuseNewerFile(fileOf(newer), ours)).rejects.toMatchObject({
      code: 'newer-file',
      message: 'Talk.gladaudio was made by a newer GladOffice; save it under another name.',
      params: { name: 'Talk.gladaudio' },
    })
    // one of this version, another kind of file, a new file: written as before
    await expect(refuseNewerFile(fileOf(ours), ours)).resolves.toBeUndefined()
    await expect(refuseNewerFile(fileOf(strToU8('RIFF')), ours)).resolves.toBeUndefined()
    const missing = {
      getFile: async () => {
        throw new DOMException('missing', 'NotFoundError')
      },
    }
    await expect(refuseNewerFile(missing, ours)).resolves.toBeUndefined()
  })
})
