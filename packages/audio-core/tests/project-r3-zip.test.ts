// SPDX-License-Identifier: Apache-2.0
// The ZIP form read as the folder is (docs/format/gladaudio.md, Limits): only mimetype,
// project.json and the sounds it names count, and the central directory is checked before
// anything inflates.
import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { packProject, readProject, unpackProject, writeProject } from '../src/project'
import { twoTracks } from './project-helpers'

const INFO = { bits: 16 as const }

/** the ZIP with the central directory's uncompressed size of `name` set to `size` */
function declaring(zip: Uint8Array, name: string, size: number): Uint8Array {
  const out = zip.slice()
  const at = new TextDecoder('latin1').decode(out).lastIndexOf(name) - 46
  new DataView(out.buffer).setUint32(at + 24, size, true)
  return out
}

describe('an audio project ZIP', () => {
  it('counts only the sounds project.json names: a large leftover take does not refuse it', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const left = 'media/1111111111111111.wav'
    const zip = declaring(
      packProject(new Map([...entries, [left, strToU8('a take left behind')]])),
      left,
      2.5 * 1024 ** 3 - 1,
    )
    const unpacked = await unpackProject(zip)
    expect(unpacked.has(left)).toBe(false)
    expect((await readProject(zip)).project.tracks).toHaveLength(2)
  })

  it('refuses a project.json past 64 MiB from the central directory, before inflating it', async () => {
    const json = new Uint8Array(80 * 1024 ** 2).fill(0x20)
    const zip = zipSync({
      mimetype: [strToU8('application/vnd.gladoffice.audio+zip'), { level: 0 }],
      'project.json': [json, { level: 6 }],
    })
    // its deflated data damaged past the start: inflating it would fail another way
    const data = new TextDecoder('latin1').decode(zip).indexOf('project.json') + 12
    zip.fill(0xff, data + 64, data + 4096)
    await expect(unpackProject(zip)).rejects.toThrow(/project\.json declares more than 64 MiB/)
  })
})
